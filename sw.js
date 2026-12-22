/* BU Dashboard service worker: only shows alerts. It caches nothing, so the page always loads fresh. */
self.addEventListener("install", function () { self.skipWaiting(); });
self.addEventListener("activate", function (e) { e.waitUntil(self.clients.claim()); });
self.addEventListener("push", function (e) {
  var d = {};
  try { d = e.data ? e.data.json() : {}; } catch (err) { d = {body: e.data ? e.data.text() : ""}; }
  e.waitUntil(self.registration.showNotification(d.title || "BU Dashboard", {
    body: d.body || "",
    tag: d.tag || undefined,
    icon: "icon-192.png",
    badge: "icon-192.png",
    data: {url: d.url || "./"}
  }));
});
self.addEventListener("notificationclick", function (e) {
  e.notification.close();
  var url = new URL((e.notification.data && e.notification.data.url) || "./", self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({type: "window", includeUncontrolled: true}).then(function (list) {
    var here = new URL(self.registration.scope).href;
    if (url.indexOf(here) === 0) for (var i = 0; i < list.length; i++) if (list[i].url.indexOf(here) === 0 && "focus" in list[i]) return list[i].focus();
    return self.clients.openWindow(url);
  }));
});
