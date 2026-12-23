# 15: Detailed dashboard

**What to build:** Information-dense screens: server health, per-process metrics, charts, events and errors.

**Blocked by:** 02

**Status:** done except host CPU and disk (live-verified 2026-12-23, pm2 7.1.4)

- [ ] Server health: CPU and disk (the agent does not send them; collect with the helper, ticket 04)
- [x] Server health: memory total, load, uptime, versions
- [x] Per-process detail: memory, CPU, heap, event loop latency, handles, uptime, restarts
- [x] Live charts
- [x] Recent events and exceptions
