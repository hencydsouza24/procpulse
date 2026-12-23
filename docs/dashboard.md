# Using the dashboard

## Overview

- **Server cards:** load averages, uptime, total memory, memory used by your apps, processes online, platform and versions.
- **Process table:** status, CPU, memory, restarts, uptime, and trend lines for CPU and memory. Click a name for details.
- **Events:** restarts, exits and uncaught exceptions, newest first.

## Process page

One chart per measure, with the lowest and highest value below it. Move the pointer over a chart to read a moment in time. Events for that process, with stack traces, are at the bottom.

Heap, event loop latency, active handles and active requests are collected by PM2 itself.

## Limits today

- Charts keep about the last hour, sampled every 5 seconds or so. Events keep the last 200. Both are lost on restart.
- Server CPU % and disk usage are not shown: PM2 7.1.4 does not send them to the agent.
- A server marked offline keeps showing its last known values.
