# 13: Request traces, slow requests, dependencies

**What to build:** Find where time goes.

**Blocked by:** 07

**Status:** blocked: @pm2/io 6.1.0 has no tracing, so agents send none (probed 2026-12-23). Option: accept OpenTelemetry traces over HTTP, which apps can already send. Needs a decision.

- [ ] Traces shown
- [ ] Slow outliers
- [ ] Dependency view
