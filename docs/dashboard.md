# Using the dashboard

## Overview

- **Server cards:** load averages, uptime, total memory, memory used by your apps, processes online, platform and versions.
- **Process table:** status, CPU, memory, restarts, uptime, and trend lines for CPU and memory. Click a name for details.
- **Trends:** over the last hour, day, week or 30 days: up/down strip with uptime, CPU and memory of the busiest apps, server CPU, memory and disk (needs the helper), app starts and exceptions, and log volume. Uptime counts only the time PM2 was reporting; grey means nothing was reported. Trends start when you update to this version.
- **Events:** restarts, exits and uncaught exceptions, newest first.

## Process page

Admins get controls at the top. Restart, reload and stop are buttons; profiles, resetting the restart counter and delete are under **More**. The tabs below hold the charts (last hour, day, week or 30 days), live logs, events with stack traces, and PM2 settings.

Heap, event loop latency, active handles and active requests are collected by PM2 itself.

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

- **Logs:** live tail of every server or one app, newest at the bottom, with search. Scroll up and it holds still until you press **Jump to newest**.
- **Errors and profiles:** exceptions grouped by message and stack frame; profile downloads.
- **Alerts and uptime:** rules (process down, server offline, restart loop, CPU, memory, exceptions, custom metrics) and HTTP or TCP checks. Each sends to its own webhook, and a recovery message follows.
- A server marked offline keeps showing its last known values.
