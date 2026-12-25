# Requests (tracing)

**Requests** shows which endpoints, jobs, database queries and other services take the time, and every step of the requests worth looking at. The data comes from [OpenTelemetry](https://opentelemetry.io), next to PM2 and separate from it.

## Send from an app

An app that PM2 runs needs only the [package](connecting-servers.md). The steps below are for everything else.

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

### A Next.js app on Vercel

Vercel has no PM2, so the app sends its requests by itself, through Vercel's own package.

1. In Procpulse, open **Servers** and create a key named after the app.
2. In the app: `npm install @vercel/otel @opentelemetry/api`
3. In the Vercel project, under **Settings**, **Environment Variables**, add these for Production. Mark the secret key as sensitive.

   ```sh
   KEYMETRICS_NODE=https://procpulse.example.com
   PM2_PUBLIC_KEY=<public key>
   PM2_SECRET_KEY=<secret key>
   ```
4. Save this as `instrumentation.ts` next to the `app` or `pages` folder (so inside `src` if you use one), and deploy:

   ```ts
   import { OTLPHttpJsonTraceExporter, registerOTel } from '@vercel/otel'

   export function register() {
     if (!process.env.KEYMETRICS_NODE) return
     registerOTel({
       serviceName: process.env.VERCEL_PROJECT_NAME,
       traceExporter: new OTLPHttpJsonTraceExporter({
         url: new URL('/v1/traces', process.env.KEYMETRICS_NODE).href,
         headers: { 'x-km-public': `${process.env.PM2_PUBLIC_KEY}`, 'x-km-secret': `${process.env.PM2_SECRET_KEY}` },
       }),
     })
   }
   ```

If the file is already there, add the import and the `traceExporter` to it. Set it only when the variables are there, so previews keep working: `traceExporter: process.env.KEYMETRICS_NODE ? new OTLPHttpJsonTraceExporter({ … }) : undefined`.

- **Set the exporter in code, as above.** With only the `OTEL_EXPORTER_OTLP_…` variables, `@vercel/otel` sends nothing here once Vercel's own collector is on for the project.
- Vercel's own tracing is not affected.
- Leave the variables out of Preview, or previews are counted together with production.
- Pages served from Vercel's cache run no code, so they are not counted. Routes on the edge runtime are listed as `GET (no route)`.
- Logs and metrics are not sent. An [uptime check](dashboard.md) on the app's address works as for any other.
- The app is not listed as a server. **Servers** keeps saying **Waiting**, and later **No PM2 server** next to the key, although it is in use.
- Procpulse has to be reachable from the internet.

Checked with Next.js 16.5 and `@vercel/otel` 2.3 running locally, not yet in a real Vercel deployment.

### The app already uses OpenTelemetry

With [`procpulse-agent`](connecting-servers.md) there is nothing to do. When the app's `package.json` or start command mentions the OpenTelemetry SDK, Langfuse, Sentry, Datadog, New Relic or Elastic, the package traces the app separately, next to what is there:

- The app's own collector, such as one in Docker Compose or CloudWatch, receives the same as before. The package does not use the app's sampling or its `OTEL_…` variables, except the lists of instrumentations to turn on or off, and does not change the trace headers the app sends.
- It also works when the app's own tracing is switched off or covers only some requests.
- When the app's own tracing covers requests too, a request has the same trace ID in Procpulse as in the app's own collector.
- Steps the app traces itself, such as AI calls for Langfuse, are listed inside the request with their name, duration and outcome. Their details, such as prompts, are not sent.
- If the app runs as ES modules and loads OpenTelemetry's own import hook, that hook goes first. Procpulse then lists its requests as `(no route)` and without database calls. The same happens with ES modules on Node before 22.22.3 or 24.11.1.
- A request lists its log lines only when the app's own tracing writes trace IDs into them. The package does not change the app's log lines.
- It costs about 40 MB of memory and up to 0.3 seconds at start.

Checked with OpenTelemetry SDK 2 and 3. Not checked next to Sentry, Datadog, New Relic or Elastic: try it outside production first. `PROCPULSE_OTEL=off` turns it off.

Without the package, add an exporter for `/v1/traces` in the app's setup code. **If it also sends to another service, such as Langfuse, do not use `OTEL_EXPORTER_OTLP_HEADERS`:** every exporter in the app sends those headers, so the other service would receive your Procpulse key. Put the key in the address instead:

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

## Metrics

**Metrics** charts any number an app reports through OpenTelemetry: its own counters, and what the Node.js instrumentation measures by itself. Use the same variables as above, with `METRICS` in place of `TRACES`:

```sh
OTEL_METRICS_EXPORTER=otlp
OTEL_EXPORTER_OTLP_METRICS_ENDPOINT=https://procpulse.example.com/v1/metrics
```

An app that sets up OpenTelemetry in its own code needs a metric exporter for `/v1/metrics` there, with the key in the address as described above.

- Each set of labels gets its own line. A chart shows the five largest; on a dashboard you choose which.
- Counters show how much was added per minute. Histograms show their average, and a second chart named `(count)` shows how often per minute. Percentiles are not kept.
- Values are kept per minute for `PROCPULSE_RETENTION_DAYS`. Instances of one app share a line: counters add up, other values are averaged.
- An app can have up to 200 combinations of metric and labels. Further ones are left out, and the page says so.
- **Labels are stored as sent**, except full addresses, client IPs, user agents and anything named `user.` or `enduser.`. Do not put personal data in the others.

## Logs without PM2

Apps that PM2 runs need nothing: it already delivers what they print. Any other app, such as a container, can send its log lines to `/v1/logs`:

```sh
OTEL_LOGS_EXPORTER=otlp
OTEL_EXPORTER_OTLP_LOGS_ENDPOINT=https://procpulse.example.com/v1/logs
```

- The app needs a logger that OpenTelemetry supports. For Winston, also install `@opentelemetry/winston-transport`. Plain `console.log` is not sent.
- The lines are on the **Logs** page, with the app listed as a source. Levels of error and above count as errors.
- Of the extra fields only the stack trace and the trace ID are kept. The message is stored as sent.
- If PM2 on a connected server runs the same app (same name, or same host and process ID), its lines are ignored here, so nothing is listed twice.

## What is kept

- Timings of every request, job, query and outgoing call, in blocks of ten minutes, for `PROCPULSE_RETENTION_DAYS`.
- Every step of requests that failed or took over a second, and of 1 in 50 of the rest, for 7 days and at most 20,000 requests.
- **Not stored:** addresses with their query, headers, bodies, prompts, error messages, and the values in SQL. Steps that are not a request, query or call keep the name the app gives them, so do not put personal data in span names.

"95% under" is within about 10% of the exact figure.

## Limits

- Only JSON is accepted (`http/json`), up to 10 MB at a time.
- A trace that spans several apps is shown whole if they all send here.
