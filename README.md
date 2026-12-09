# KeRoDi

KeRoDi is a companion app for Hertz Freerider. It shows available routes, lets you
filter them, and sends background alerts for saved pickup/return listeners. The home
screen links to the original [hertzfreerider.se](https://hertzfreerider.se/) site for
booking.

## Get started

1. Install dependencies

   ```bash
   npm install
   ```

2. Start the app

   ```bash
   npx expo start
   ```

In the output, you'll find options to open the app in a

- [development build](https://docs.expo.dev/develop/development-builds/introduction/)
- [Android emulator](https://docs.expo.dev/workflow/android-studio-emulator/)
- [iOS simulator](https://docs.expo.dev/workflow/ios-simulator/)
- [Expo Go](https://expo.dev/go), a limited sandbox for trying out app development with Expo

You can start developing by editing the files inside the **src/app** directory. This project uses [file-based routing](https://docs.expo.dev/router/introduction).

## Get a fresh project

When you're ready, run:

```bash
npm run reset-project
```

This command will move the starter code to the **app-example** directory and create a blank **app** directory where you can start developing.

### Other setup steps

- To set up ESLint for linting, run `npx expo lint`, or follow our guide on ["Using ESLint and Prettier"](https://docs.expo.dev/guides/using-eslint/)
- If you'd like to set up unit testing, follow our guide on ["Unit Testing with Jest"](https://docs.expo.dev/develop/unit-testing/)
- Learn more about the TypeScript setup in this template in our guide on ["Using TypeScript"](https://docs.expo.dev/guides/typescript/)

## Learn more

To learn more about developing your project with Expo, look at the following resources:

- [Expo documentation](https://docs.expo.dev/): Learn fundamentals, or go into advanced topics with our [guides](https://docs.expo.dev/guides).
- [Learn Expo tutorial](https://docs.expo.dev/tutorial/introduction/): Follow a step-by-step tutorial where you'll create a project that runs on Android, iOS, and the web.

## Join the community

Join our community of developers creating universal apps.

- [Expo on GitHub](https://github.com/expo/expo): View our open source platform and contribute.
- [Discord community](https://chat.expo.dev): Chat with Expo users and ask questions.

## Freerider alerts

The Freerider tab reads a worker-owned cache of the public Hertz feed. Devices do not poll hertzfreerider directly: tab opens and filter changes use the cache only, while scheduled polls, Start baselines, and manual app update checks share one 60-second fetch throttle. It adds ±10% jitter, honours `Retry-After`, backs off on failures, and exposes `/routes` and `/poll-now` for the app. The visible **Updated** time comes from the last real Hertz fetch, not from cache reads. The tab also shows the remaining cooldown until the next real Hertz fetch is allowed: normally 60 seconds, longer after feed errors. A floating update notification appears when the cooldown ends and stays until tapped; tapping it triggers the manual check. The list updates when the tab is opened or the notification is tapped, not on a background timer. Route lists and location suggestions use Swedish alphabet ordering, with Å, Ä, and Ö after Z. The store list is worker-owned through `/locations` and cached on-device for seven days as an offline fallback; the Freerider route filter and Listeners editor reuse that same cache instead of fetching Hertz directly.

The **Freerider** tab has its own inline FROM/TO route filter for the visible route list only. Tick more than one store in either field to match any of the selected stores. Saved listener jobs live on the separate **Listeners** tab: each row has a checkbox that starts or stops it, a hamburger menu for editing, reordering, or deleting it, and inline FROM/TO editing. **Add listener** creates another job, and **Stop all** stops every active listener. Listener rules never change the route list filter. The worker groups overlapping alerts per device token, so two matching listeners do not produce duplicate pushes. **Settings** keeps only worker connection, notifications, and route-list view options.

Fresh installs default to `http://100.77.0.70:8787` in **Settings → Worker connection**. Tailscale must be connected; no worker token is needed. **Test** also reports worker and host RAM usage from `/health`. A custom build can override the default with `EXPO_PUBLIC_FREERIDER_PUSH_ENDPOINT`. The worker is the authoritative history store and keeps every route state indefinitely; it records history on every real feed fetch, even when no push listener is active. The app keeps worker history only in memory for the current session. **Settings → Traffic log** shows realtime, sanitized app/host → worker → hertzfreerider events with timestamps, direction, event, and success/failure state. The shared worker log contains only host/worker traffic; each device records its own app traffic locally. The log follows the tail by default, can be paused without losing your place, and **Clear log** clears only that device's view. See [Freerider push worker](docs/freerider-push-worker.md) for the full API and configuration.

## CI / builds

The Android APK is built automatically on the on-device Jenkins worker when a pull request is opened, reopened, or receives new commits. PR builds publish the `jenkins/android-apk` status check, which is required before merging into `main`. Merged `main` is also built by SCM polling. PR branches can be built on demand from Jenkins using the `BRANCH` build parameter.

A push to `main` also triggers `kerodi-worker-deploy`, which fast-forwards the host repository, validates the scripts, restarts only the affected services, waits for `/health`, and records the deployed SHA. Redelivered webhooks are ignored once that SHA matches. See the [always-on host runbook](docs/operations/README.md) for the webhook filters and job setup.

The Freerider push worker, the Jenkins controller, and the build agent are connected over Tailscale. GitHub reaches Jenkins through a webhook-only Funnel proxy, so the Jenkins UI is not publicly exposed. See [Tailscale setup](docs/tailscale-setup.md) and the [always-on host runbook](docs/operations/README.md) for recovery steps.
