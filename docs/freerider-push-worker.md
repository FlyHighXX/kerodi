# Freerider push worker

Low-traffic alerts are sent by the tiny worker in `scripts/freerider-push-worker.mjs`. The app does not poll hertzfreerider directly; it reads the worker's cached feed. One throttled poll serves all active listeners, Start baselines, and explicit checks; ordinary tab opens and filter changes use the cache only.

For reaching the worker from other networks, run it behind Tailscale and use a tailnet address in **Settings → Worker connection**. See [Tailscale setup](./tailscale-setup.md).

## 1. Run the worker

```bash
SESSIONS_FILE="./.freerider-sessions.json" \
HISTORY_FILE="./.freerider-history.json" \
POLL_SECONDS=60 \
CONTROL_PORT=8787 \
npm run freerider:worker
```

The worker listens on `0.0.0.0:8787` and exposes:

| Method | Path | Body | Purpose |
|---|---|---|---|
| `GET` | `/health` | — | Health check; includes worker and host memory when available |
| `GET` | `/routes` | — | Cached normalized feed only; bootstraps once if the worker has never fetched |
| `GET` | `/locations` | — | Worker-owned store list; fetches Hertz at most once per locations TTL |
| `POST` | `/poll-now` | `{}` | Throttled manual refresh + alert processing for the app update notification |
| `POST` | `/` | `{ token, from, to }` | Legacy preferences ack from older app builds; does not start a listener |
| `POST` | `/start` | `{ token, from, to, durationMinutes, excludeCountry? }` | Start a listener with a fresh baseline |
| `POST` | `/stop` | `{ token, id }` | Stop one listener |
| `GET` | `/history?since=<ms>` | — | Worker-owned history; returns records updated at or after `since`, or all records when omitted |
| `POST` | `/status` | `{ token, since? }` | List active listeners (legacy builds also receive history here) |
| `GET` | `/logs?since=<id>` | — | Sanitized host/worker/Hertz traffic events for the Settings log view |
| `GET` | `/worker-alerts` | — | Watchdog alert state and registered device count |
| `POST` | `/worker-alerts` | `{ token, enabled }` | Register or remove this device's worker-down push token |

`GET /health` returns the active session count plus a `memory` block. `workerRssMiB` and `workerHeapUsedMiB` come from the worker process; `hostTotalMiB` and `hostAvailableMiB` come from `/proc/meminfo` when the host exposes it. **Settings → Worker connection → Test** displays the worker RSS and host RAM, which makes it possible to check the 8 GB host without opening a shell. The watchdog health request uses the same endpoint and records the worker and host figures in the shared traffic log.

All fetches — scheduled polls, Start baselines, and manual app update checks — share one throttle of `ROUTE_REFRESH_SECONDS` (default 60s). Normal app reads use `/routes` and do not fetch hertzfreerider. Scheduled polls add ±10% jitter. Feed errors back off exponentially up to `MAX_BACKOFF_SECONDS` (default 600s), and `Retry-After` is honoured. With one active listener this is about 1,440 hertz requests/day instead of 8,640.

Both `/routes` and `/poll-now` return `nextAllowedAt`: the earliest epoch ms when another real Hertz fetch is allowed. It is the later of the normal throttle and any failure backoff. The app shows **Next update in {{seconds}}s** while this cooldown is active and **Ready for update** once it has passed. A floating update notification appears at the top of the route list; it stays until tapped and triggers the manual check. The app does not poll on a background timer, so the list otherwise refreshes only when the tab is opened. Forced checks during the cooldown return the cached feed without making a Hertz request.

The store list is also worker-owned. `/locations` caches the full Hertz locations response for `LOCATIONS_REFRESH_SECONDS` (default seven days) and returns the same `fetchedAt`/`nextAllowedAt` shape. Devices keep a seven-day local copy as an offline fallback, so a fresh cache makes no app → worker request at all. With many users, Hertz still sees at most one locations request per TTL: device caches absorb reads and the worker throttle absorbs misses. Location errors back off from 60s up to `MAX_BACKOFF_SECONDS` and honour `Retry-After`.

The worker keeps a bounded, sanitized shared traffic log in `TRAFFIC_LOG_FILE`, but it records only host/worker traffic: host → worker requests from loopback checks such as the watchdog health probe, worker → Hertz feed and locations fetches (including throttled skips), and worker → Expo push attempts with timestamps, source, destination, event, success/failure state, HTTP status, duration, and a small count/detail string. Request bodies, push tokens, and worker URLs are never stored. App → worker requests are not written to the shared file; each device records its own app → worker events in memory, including failures that happen before a worker reply. App requests still send `X-Kerodi-Client: app`, so app traffic through a loopback proxy is classified as app and stays out of the shared log. On startup the worker removes legacy app → worker records from the shared file. The same events also update compact daily Hertz counters in `TRAFFIC_STATS_FILE` (30 days by default), which survive the bounded raw-log rotation. Each day stores success/failure/skipped totals, per-event counts, and the number of Hertz response-body bytes downloaded for that day. `/logs` returns the last seven worker-local days plus today's totals, usage bytes, and per-event counts, and measures the previous response build (rows, response bytes, heap delta, and duration). **Settings → Traffic log** merges the shared worker events with the device's local events and refreshes every two seconds while the screen is open. The `/logs` read itself is not logged by the worker to avoid a feedback loop. In the app, log rows are one-line **Time / Level / Send / Receive / Request** columns sized to the screen, with the newest event at the bottom like a log tail. Timestamps use a fixed 24-hour clock; the web log shows the full `YYYY-MM-DD HH:MM:SS` timestamp when the window is wide enough, and always shows the complete time instead of truncating it.

The default hosted worker (`https://kerodi-freerider.kerodi.workers.dev`) keeps the same log in Workers KV and stores daily Hertz counters under the `traffic-stats-v1` key, grouped by the `Europe/Stockholm` day. It also stores the downloaded Hertz response-body bytes for each day. Its `/logs` response reports the current response build and log-buffer sizes; because the Workers runtime does not expose heap usage, that heap figure is an estimate and is marked with `~` in the app. The public worker records Hertz location fetches as well as route fetches. Buckets created before byte tracking was added have no byte count and are shown as `—` instead of `0 B`. A **Pause following** / **Scroll to latest** toggle controls auto-scroll: following stays on until you explicitly pause it, and every new event snaps back to the tail even if you scrolled away in the meantime. When paused, the current position is left alone as events arrive. **Clear log** asks for confirmation, then clears only this device's view and local events; the shared worker log is kept. Tap any row for a detail view with the full direction names, timestamp, detail string, HTTP status, duration, and request ID. The two-second `GET /logs` poller is hidden by default; use **Show log reads** to see it, filter by text, or filter by **All / Info / Error / Skip**.

Worker-down alerts are separate from route alerts. **Settings → Worker-down alerts** registers the device token through `POST /worker-alerts`; the worker itself never sends worker-status pushes. The local watchdog checks `http://127.0.0.1:8787/health` with a timeout, writes crash/restart entries under `~/.kerodi`, and calls `scripts/freerider-worker-alert.mjs down` or `up`. That helper sends pushes on the separate Android `worker` channel and deduplicates notifications until recovery. A fresh `worker-manual-restart` marker suppresses crash alerts during controlled deploys. The Freerider tab shows **Worker unreachable — showing cached routes** whenever its own worker read fails.

Multiple listeners can run for the same token. One feed poll serves all active listeners, and matches are grouped into one push per user to avoid duplicates. `excludeCountry` (for example `"NO"`) suppresses alerts for routes whose pickup or return country matches, and is also returned in `/status` so the app can keep active listeners in sync with the setting.

Each real feed fetch records detected route IDs in `HISTORY_FILE`, whether or not a push listener is active; cached reads do not. Routes that leave the feed are marked `unavailable` (or `expired` once their `expireTime` has passed). The worker is the single source of truth: the app fetches history through `/history` on each refresh, keeps it only in memory for the current session, and deletes the old device-owned history copy on first launch. This powers the route list and the **History** sheet without making history device-specific.

Each status change is appended to a per-route transition list: detected, unavailable, expired, or available again. Inactive rows are re-checked on every poll, so `unavailable` becomes `expired` when `expireTime` passes. The app keeps every recorded transition per route plus a lifetime reappearance count and total time unavailable; route rows themselves are never pruned. Timestamps are shown as `Detected HH:MM` only, because the Hertz API does not expose a posted timestamp; the recorded time is when the worker first saw the route. Past transitions cannot be backfilled — recording starts with this version.

A route that disappears and later returns sends **Freerider route available again** instead of the generic new-route alert. This also applies to routes that were present when the listener started. Reappearances are excluded from the new-route alert in the same poll and deduplicated per listener, so one return produces one push. Tap **View full history** (or the `Seen again` line) on a route card, or tap a route in the History sheet, to see its full transition timeline.

### Environment variables

| Variable | Default | Purpose |
|---|---|---|
| `POLL_SECONDS` | `60` | Listener poll interval and shared refresh throttle |
| `ROUTE_REFRESH_SECONDS` | same as `POLL_SECONDS` | Minimum seconds between any two hertz fetches |
| `LOCATIONS_REFRESH_SECONDS` | `604800` (7 days) | Minimum seconds between hertz locations fetches (60s–30 days) |
| `MAX_BACKOFF_SECONDS` | `600` | Maximum backoff after repeated feed errors |
| `SESSIONS_FILE` | `./.freerider-sessions.json` | Session + seen-state file |
| `HISTORY_FILE` | `./.freerider-history.json` | Persistent worker-owned history file; use an absolute path in systemd |
| `CONTROL_PORT` | `8787` | HTTP control port |
| `CONTROL_HOST` | `0.0.0.0` | Bind address |
| `EXPO_PUSH_URL` | Expo Push API | Override for testing |
| `TRAFFIC_LOG_FILE` | `./.freerider-traffic-log.json` | Persistent bounded shared host/worker traffic log; use an absolute path on the host |
| `TRAFFIC_LOG_LIMIT` | `500` | Number of recent traffic events kept (50–1000) |
| `TRAFFIC_STATS_FILE` | next to the traffic log | Persistent daily Hertz counters used by the traffic stats panel |
| `TRAFFIC_STATS_DAYS` | `30` | Days of daily Hertz counters kept (7–365) |
| `WORKER_PID_FILE` | `./freerider-worker.pid` | PID written at startup and removed on graceful shutdown |
| `WORKER_ALERTS_FILE` | `./worker-alerts.json` | Push tokens and watchdog down/recovery state |

## 2. App configuration

The app starts with `http://100.77.0.70:8787` pre-filled in **Settings → Worker connection**, and any override is saved on the device. Tailscale must be connected on the device running the app; no worker token is needed. A build-time `EXPO_PUBLIC_FREERIDER_PUSH_ENDPOINT` can replace that default for custom builds.

The Freerider tab reads cached `/routes`; tab focus and filter toggles only re-filter the local list. Pull-to-refresh uses the throttled `/poll-now` endpoint, so the device never makes its own hertzfreerider request. The visible **Updated** time comes from the worker's `fetchedAt` (the last real Hertz fetch), so cache reads and throttled checks do not move it. Route lists and location suggestions use Swedish alphabet ordering, with Å, Ä, and Ö after Z. The store list comes from worker-owned `/locations` and is cached on device for seven days; the Freerider route filter and Listeners editor reuse that same cache instead of fetching directly. Open **Settings → Traffic log** for a realtime view of app, worker, and Hertz traffic.

Use a Tailscale address when the app is not on the same LAN as the worker. In this setup, the worker and Jenkins share one host:

```text
Worker: http://100.77.0.70:8787
Jenkins: http://100.77.0.70:8080
```

Use `Test` in Settings to check the connection. Saved addresses work across builds; switching from a LAN address to a VPN or public address does not require a rebuild. Android cleartext traffic is enabled through `expo-build-properties` so plain HTTP to the worker is allowed.

In the app:

1. Open **Settings → Worker connection**; the worker URL is already filled in. Tap **Save** to keep it, or change it first.
2. On the **Freerider** tab, set the inline FROM/TO route filter. Tick several stores to match any of them within each field. This only changes the visible route list.
3. Open the **Listeners** tab, tap **Add listener**, and set FROM/TO inline. Pick a store from the checkbox suggestions or type a city/name.
4. Tap the row's checkbox to start listening. The first time, Android asks for notification permission and the app registers the push token automatically.
5. Use the duration control in the listener panel to choose the listener duration. Add more listeners and tick each checkbox to run them at the same time. Untick a row to stop it, use **Stop all** to stop every listener, and use the hamburger menu to edit, reorder, or delete saved listeners.

Starting a listener saves a baseline of current route IDs, so existing routes do not trigger an immediate new-route alert. If one of those routes later leaves and returns, it does trigger an available-again alert. The listener expires automatically when its duration ends.

## 3. Booking links

Route links open `hertzfreerider.se` in the in-app WebView and use the site’s own route card and **Book** button to enter the booking flow. No pickup time is preselected — the booking page opens on the time-selection step so you can choose it yourself. The site requires this route-selection step; a bare `/booking-flow#id=…` deep link redirects to the start page.

## 4. Notification tap

Tapping the push opens the Freerider tab.
