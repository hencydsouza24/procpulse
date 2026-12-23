# 30: OpenTelemetry metrics

**What to build:** Any metric an app reports through OpenTelemetry, charted and usable on dashboards.

**Status:** ready-for-agent

- [ ] Accept gauges, sums and histograms as JSON on /v1/metrics
- [ ] Browse and chart them by app, split by one label
- [ ] Use them on custom dashboards
- [ ] A cap on distinct series, so one bad label cannot fill the disk
