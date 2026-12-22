# Alerts (Web Push)

`worker.js` is the Cloudflare Worker `bu-dashboard-push` (https://bu-dashboard-push.samuelling.workers.dev), with one KV namespace bound as `PUSH` (`bu-dashboard-push`, id 77306881ab9c4913b1ef712fabb24465).

- The dashboard's **Alerts** card (Today page) turns alerts on for a device: Safari on the Mac, the Home Screen app on iPhone or iPad (iOS only allows web alerts from a Home Screen app), or Chrome. Turning on sends the director key once; the Worker checks it against the Apps Script backend and does not keep it.
- Sam's scheduled Claude tasks (hourly inbox drafts, nightly desk check) post to `/send` with a send token. Only its SHA-256 is in KV; the token lives in Sam's Dropbox (`/Sam Ling/Claude/Keys/bu-dashboard-push-token.txt`). Use curl: Cloudflare refuses Python's urllib user agent.
- VAPID keys are made by the Worker on first use and stay in KV.

| Route | Who | What |
| --- | --- | --- |
| `GET /vapid` | anyone | public VAPID key |
| `POST /claim {token}` | once | sets the send token's hash; refuses after that |
| `POST /send {token, title, body, url, tag, kind, urgent}` | tasks | logs the alert and pushes it to every device |
| `POST /subscribe {key, sub, label}` | dashboard | adds this device |
| `POST /unsubscribe {key, endpoint}` | dashboard | removes it |
| `POST /feed {key, endpoint}` | dashboard | last 60 alerts and the device list |
| `POST /test {key}` | dashboard | test alert to every device |

Deploy: there is no workflow and no API token in this repo. The live code was uploaded from the Cloudflare dashboard (Workers > bu-dashboard-push > Edit code). Paste `worker.js` there and deploy, keeping the `PUSH` binding. To start over with a new send token, delete the `tokenhash` key in the KV namespace and claim again.
