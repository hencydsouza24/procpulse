# Using the dashboard

## Overview

- **Server cards:** load averages, uptime, total memory, memory used by your apps, processes online, platform and versions.
- **Process table:** status, CPU, memory, restarts, uptime, and trend lines for CPU and memory. Click a name for details.
- **Trends:** over a preset range up to 30 days, or your own dates: up/down strip with uptime, CPU and memory of the busiest apps, server CPU, memory and disk (needs the helper), app starts and exceptions, and log volume. Uptime counts only the time PM2 was reporting; grey means nothing was reported. Trends start when you update to this version.
- **Events:** restarts, exits and uncaught exceptions, newest first.

## Process page

Admins get controls at the top. Restart, reload and stop are buttons; profiles, resetting the restart counter and delete are under **More**. The tabs below hold the charts, live logs, events with stack traces, and PM2 settings.

Heap, event loop latency, active handles and active requests are collected by PM2 itself.

## Alerts

A rule watches for a process down, a server offline, a restart loop, CPU, memory, an exception, a custom metric from PM2 or an [OpenTelemetry metric](requests.md#metrics).

- **Where:** all servers and apps, or only the ones you pick.
- **When:** optionally only after it lasts a number of seconds, with a wait before it alerts again.
- **Also do:** restart or reload the app, or record a CPU or heap profile.

A rule on an OpenTelemetry metric watches every set of labels on its own and looks at the last full minute. It cannot act on the app, and stays silent while the app sends nothing.

An uptime check opens a website, API or port on a schedule. It can expect a status code or some text, retry before alerting, and warn about slow answers or a certificate that expires soon.

Rules and checks can each send to a webhook (Slack, or anything that accepts a JSON POST, with an optional header), an email address and PagerDuty. A recovery message follows. Use **Test** to send a sample, and **Pause** to silence one without deleting it.

Email needs `PROCPULSE_SMTP_URL` and `PROCPULSE_SMTP_FROM` in `.env`.

### Public status page

`/status` shows your uptime checks to anyone, without a login: name, up or down, and one bar per day for the last 30 days. Nothing is on it until you edit a check and tick **Show on the public status page**.

It never shows addresses, error details, or that other checks exist. The name is public, so choose one you are happy to share. A check counts as down there once it would send an alert, so after its retries. History goes back as far as `PROCPULSE_RETENTION_DAYS` and can be a minute old.

The page is part of Procpulse: when Procpulse is down, so is the page.

## Links and updates

The address holds the page, time range, tab and log search, so you can bookmark or share a view. Links from before 0.5 (`/#/logs`) still work.

Admins see a notice when a new release is out. Procpulse asks GitHub every 6 hours; set `PROCPULSE_UPDATE_CHECK=off` to never ask.

## Limits today

- Samples are stored about every 10 seconds, with events and logs, for `PROCPULSE_RETENTION_DAYS` (30). Logs are also capped at a million lines.
- Server CPU, memory and disk need the [helper](connecting-servers.md#helper).
- Profiles need `@pm2/io` in the app.

## PM2 settings

With the helper, admins can open the **Settings** tab on a process: memory limit, unstable restart cap, restart delay, crash backoff, kill timeout, scheduled restart, and instance count for cluster apps.

- PM2 restarts the app to apply them; only changing the instance count does not.
- They apply to every instance with that name.
- An ecosystem file overrides them at the next deploy, and a reboot forgets them unless you run `pm2 save` on the server.

## Other pages

- **Apps:** one row per app across all servers, with its instances merged: errors, response time, requests per minute (these two need `@pm2/io` in the app), `NODE_ENV`, and the git version if PM2 runs with `PM2_ENABLE_GIT_PARSING=true`.
- **Requests:** slow endpoints, jobs and queries, step by step. Needs [OpenTelemetry in the app](requests.md).
- **Metrics:** charts of every number an app reports [through OpenTelemetry](requests.md#metrics).
- **Service map:** which app calls which app, database and outside service, and where calls fail. Same source as Requests.
- **Servers:** keys, the helper, and removing a server that is gone. A removed server comes back if it connects again.
- **Logs:** live tail of every server or one app, newest at the bottom, with search. Scroll up and it holds still until you press **Jump to newest**. To look further back, set **Up to** a date and time or press **Older lines**.
- **Errors and profiles:** exceptions grouped by message and stack frame. Admins can open a CPU or heap profile as a flame chart with the slowest functions below it, download it or delete it. Choose a box in the chart to zoom into it.
- **Dashboards:** your own charts, shared with everyone who can sign in. A chart draws CPU, memory, restarts, a custom metric or an OpenTelemetry metric for up to five apps, from any server, as lines or filled areas.
- **Alerts and uptime:** see below.
- A server marked offline keeps showing its last known values.
