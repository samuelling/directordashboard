// BU Dashboard push: sends Web Push alerts (Safari on Mac, iPhone and iPad Home Screen
// apps, Chrome) to the devices that turned alerts on in the dashboard.
//
// Who may do what:
//   subscribe / unsubscribe / feed / test : anyone holding the dashboard key. The key is
//     checked against the dashboard's own Apps Script backend and never stored here.
//   send : anyone holding the send token (Sam's scheduled Claude tasks). Only a SHA-256
//     hash of it is kept, set once with /claim. The token itself lives in Sam's Dropbox.
//
// Storage (KV namespace bound as PUSH): vapid (key pair, made on first use), tokenhash,
// subs (push subscriptions), log (last 60 alerts). No email content beyond the alert text.

const ORIGINS = ["https://linglab.org", "http://localhost:8731"];
const BACKEND = "https://script.google.com/macros/s/AKfycbzEvyhVxuqA9G0w4c9gyUHHB9JDqtDa3fqZFyhNc6G5taf9oS3BWKQzsQPXj0qCFhIN/exec";
const CONTACT = "mailto:samling@bu.edu";
const LOG_MAX = 60;

const enc = new TextEncoder();
const b64u = {
  enc(buf) {
    const b = new Uint8Array(buf); let s = "";
    for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
    return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  },
  dec(str) {
    const s = atob(str.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((str.length + 3) % 4));
    const b = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i);
    return b;
  },
};
const cat = (...parts) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
};
async function sha256hex(s) {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(s)));
  return [...d].map((x) => x.toString(16).padStart(2, "0")).join("");
}

// ---------- VAPID ----------
async function vapid(env) {
  let v = await env.PUSH.get("vapid", "json");
  if (!v) {
    const kp = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
    const priv = await crypto.subtle.exportKey("jwk", kp.privateKey);
    const pub = b64u.enc(await crypto.subtle.exportKey("raw", kp.publicKey));
    v = { priv, pub };
    await env.PUSH.put("vapid", JSON.stringify(v));
  }
  return v;
}
async function vapidHeader(env, endpoint) {
  const v = await vapid(env);
  const key = await crypto.subtle.importKey("jwk", v.priv, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const head = b64u.enc(enc.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const body = b64u.enc(enc.encode(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: CONTACT })));
  const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, enc.encode(head + "." + body));
  return `vapid t=${head}.${body}.${b64u.enc(sig)}, k=${v.pub}`;
}

// ---------- payload encryption (RFC 8291, aes128gcm) ----------
async function hkdf(salt, ikm, info, bytes) {
  const k = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, k, bytes * 8));
}
export async function encryptPayload(sub, text) {
  const uaPub = b64u.dec(sub.keys.p256dh), auth = b64u.dec(sub.keys.auth);
  const ua = await crypto.subtle.importKey("raw", uaPub, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const as = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const asPub = new Uint8Array(await crypto.subtle.exportKey("raw", as.publicKey));
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: ua }, as.privateKey, 256));
  const ikm = await hkdf(auth, shared, cat(enc.encode("WebPush: info\0"), uaPub, asPub), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, enc.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(salt, ikm, enc.encode("Content-Encoding: nonce\0"), 12);
  const aes = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, aes, cat(enc.encode(text), new Uint8Array([2]))));
  const rs = new Uint8Array([0, 0, 16, 0]); // 4096
  return cat(salt, rs, new Uint8Array([asPub.length]), asPub, ct);
}

async function pushOne(env, sub, msg) {
  const body = await encryptPayload(sub, JSON.stringify(msg));
  const headers = {
    Authorization: await vapidHeader(env, sub.endpoint),
    "Content-Encoding": "aes128gcm",
    "Content-Type": "application/octet-stream",
    TTL: "86400",
    Urgency: msg.urgent ? "high" : "normal",
  };
  const topic = String(msg.tag || "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 32);
  if (topic) headers.Topic = topic;
  const r = await fetch(sub.endpoint, { method: "POST", headers, body });
  return r.status;
}

async function pushAll(env, msg) {
  const subs = (await env.PUSH.get("subs", "json")) || [];
  let sent = 0, failed = 0; const keep = [];
  for (const s of subs) {
    try {
      const st = await pushOne(env, s, msg);
      if (st === 404 || st === 410) continue;          // gone: drop it
      keep.push(s);
      if (st >= 200 && st < 300) sent++; else failed++;
    } catch (e) { keep.push(s); failed++; }
  }
  if (keep.length !== subs.length) await env.PUSH.put("subs", JSON.stringify(keep));
  return { sent, failed, removed: subs.length - keep.length, devices: keep.length };
}

// ---------- auth ----------
const keyOk = new Map();
async function checkKey(key) {
  if (!key || typeof key !== "string" || key.length > 400) return false;
  const h = await sha256hex(key), hit = keyOk.get(h);
  if (hit && hit > Date.now()) return true;
  const r = await fetch(BACKEND, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify({ key, action: "push-check" }), redirect: "follow" });
  let j = null; try { j = await r.json(); } catch (e) { return false; }
  const ok = !!j && j.error !== "auth";
  if (ok) keyOk.set(h, Date.now() + 10 * 60 * 1000);
  return ok;
}
async function checkToken(env, token) {
  const want = await env.PUSH.get("tokenhash");
  return !!want && typeof token === "string" && token.length >= 24 && (await sha256hex(token)) === want;
}

// ---------- http ----------
function cors(req) {
  const o = req.headers.get("Origin");
  return {
    "Access-Control-Allow-Origin": ORIGINS.includes(o) ? o : ORIGINS[0],
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    Vary: "Origin",
  };
}
const clean = (s, n) => String(s == null ? "" : s).replace(/[\u0000-\u001f]/g, " ").slice(0, n);

export default {
  async fetch(req, env) {
    const url = new URL(req.url), path = url.pathname.replace(/\/+$/, "") || "/";
    const out = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...cors(req) } });
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(req) });
    if (path === "/" && req.method === "GET") return out({ ok: true, what: "BU Dashboard push", claimed: !!(await env.PUSH.get("tokenhash")) });
    if (path === "/vapid" && req.method === "GET") return out({ ok: true, key: (await vapid(env)).pub });
    if (req.method !== "POST") return out({ ok: false, error: "method" }, 405);

    let d = {};
    try { d = await req.json(); } catch (e) { return out({ ok: false, error: "json" }, 400); }

    if (path === "/claim") {
      if (await env.PUSH.get("tokenhash")) return out({ ok: false, error: "claimed" }, 409);
      if (typeof d.token !== "string" || d.token.length < 32) return out({ ok: false, error: "short" }, 400);
      await env.PUSH.put("tokenhash", await sha256hex(d.token));
      return out({ ok: true });
    }

    if (path === "/send") {
      if (!(await checkToken(env, d.token))) return out({ ok: false, error: "auth" }, 401);
      const msg = { title: clean(d.title, 120) || "BU Dashboard", body: clean(d.body, 900), url: clean(d.url, 600), tag: clean(d.tag, 64), kind: clean(d.kind, 24), urgent: !!d.urgent, t: new Date().toISOString() };
      const log = (await env.PUSH.get("log", "json")) || [];
      log.unshift(msg); await env.PUSH.put("log", JSON.stringify(log.slice(0, LOG_MAX)));
      return out({ ok: true, ...(await pushAll(env, msg)) });
    }

    if (!(await checkKey(d.key))) return out({ ok: false, error: "auth" }, 401);

    if (path === "/subscribe") {
      const s = d.sub;
      if (!s || typeof s.endpoint !== "string" || !/^https:\/\//.test(s.endpoint) || !s.keys || !s.keys.p256dh || !s.keys.auth) return out({ ok: false, error: "sub" }, 400);
      const subs = ((await env.PUSH.get("subs", "json")) || []).filter((x) => x.endpoint !== s.endpoint);
      subs.push({ endpoint: s.endpoint, keys: { p256dh: s.keys.p256dh, auth: s.keys.auth }, label: clean(d.label, 60), added: new Date().toISOString() });
      await env.PUSH.put("subs", JSON.stringify(subs.slice(-20)));
      return out({ ok: true, devices: Math.min(subs.length, 20) });
    }
    if (path === "/unsubscribe") {
      const subs = ((await env.PUSH.get("subs", "json")) || []).filter((x) => x.endpoint !== d.endpoint);
      await env.PUSH.put("subs", JSON.stringify(subs));
      return out({ ok: true, devices: subs.length });
    }
    if (path === "/feed") {
      const subs = (await env.PUSH.get("subs", "json")) || [];
      return out({ ok: true, log: (await env.PUSH.get("log", "json")) || [], devices: subs.map((s) => ({ label: s.label, added: s.added, mine: s.endpoint === d.endpoint })) });
    }
    if (path === "/test") {
      const msg = { title: "BU Dashboard", body: "Alerts are on. This is a test from the dashboard.", url: "https://linglab.org/directordashboard/", tag: "test", kind: "test", t: new Date().toISOString() };
      return out({ ok: true, ...(await pushAll(env, msg)) });
    }
    return out({ ok: false, error: "path" }, 404);
  },
};
