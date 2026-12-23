# Requests (tracing)

**Requests** shows which endpoints, jobs, database queries and other services take the time, and every step of the requests worth looking at. The data comes from [OpenTelemetry](https://opentelemetry.io), next to PM2 and separate from it.

## Send from an app

Use a server key from the **Servers** page. In the app:

```sh
npm install @opentelemetry/api @opentelemetry/auto-instrumentations-node
```

Set these and restart it:

```sh
OTEL_SERVICE_NAME=my-app
OTEL_EXPORTER_OTLP_TRACES_ENDPOINT=https://procpulse.example.com/v1/traces
OTEL_EXPORTER_OTLP_HEADERS=x-km-public=<public key>,x-km-secret=<secret key>
OTEL_EXPORTER_OTLP_PROTOCOL=http/json
NODE_OPTIONS=--require=@opentelemetry/auto-instrumentations-node/register
```

### The app already uses OpenTelemetry

Add an exporter for `/v1/traces` in its setup code. **If it also sends to another service, such as Langfuse, do not use `OTEL_EXPORTER_OTLP_HEADERS`:** every exporter in the app sends those headers, so the other service would receive your Procpulse key. Put the key in the address instead:

```
https://<public key>:<secret key>@procpulse.example.com/v1/traces
```

## Logs and requests

OpenTelemetry adds the trace ID to lines written with Winston, Pino or Bunyan. PM2 then delivers those lines as usual, and Procpulse connects the two:

- A request lists its log lines.
- **Logs** offers **Requests in these lines** for the ones that were kept.

This needs a logger that prints its extra fields. Lines from plain `console.log` have no ID.

## Service map

**Service map** draws which app calls which app, database and outside service, from the same traces. Red means at least 1% of the calls failed. Point at a box to see only its connections; choose an app to open its requests.

- An app appears by name once it sends traces itself. Until then its callers show its address.
- An address that several apps answer, such as a gateway, stays an address.
- Jobs passed through a queue are not connected to the app that queued them.

## What is kept

- Timings of every request, job, query and outgoing call, in blocks of ten minutes, for `PROCPULSE_RETENTION_DAYS`.
- Every step of requests that failed or took over a second, and of 1 in 50 of the rest, for 7 days and at most 20,000 requests.
- **Not stored:** addresses with their query, headers, bodies, prompts, error messages, and the values in SQL. Steps that are not a request, query or call keep the name the app gives them, so do not put personal data in span names.

"95% under" is within about 10% of the exact figure.

## Limits

- Only JSON is accepted (`http/json`), up to 10 MB at a time.
- A trace that spans several apps is shown whole if they all send here.
