# 30: OpenTelemetry metrics

**What to build:** Any metric an app reports through OpenTelemetry, charted and usable on dashboards.

**Status:** done

- [x] Accept gauges, sums and histograms as JSON on /v1/metrics
- [x] Browse and chart them by app, split by one label
- [x] Use them on custom dashboards
- [x] A cap on distinct series, so one bad label cannot fill the disk
