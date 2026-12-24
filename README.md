# Procpulse

Self-hosted monitoring for [PM2](https://github.com/Unitech/pm2). Your servers report to a dashboard you run, using the agent that already ships with PM2. No changes to your apps, no paid plan.

![Overview: server health, process table with trends, recent events](docs/images/overview.png)

> **Early.** See [Status](#status) for what has been checked against a real PM2 and what only against a stand-in.

## What you get today

- Every server and process in one place: status, CPU, memory, restarts, uptime
- Server load, total memory, Node and PM2 versions
- Per-process charts: CPU, memory, restarts, heap, event loop latency, active handles and requests
- One [npm package](docs/connecting-servers.md) that turns all of this on for an app run by PM2
- Restart events and uncaught exceptions with stack traces, grouped into issues
- Restart, reload and reset from the browser; stop, start, delete and host CPU, memory and disk with the [helper](docs/connecting-servers.md#helper)
- Live logs with search, and stored history (30 days by default)
- Alerts and HTTP/TCP uptime checks, sent to Slack or any webhook, email or PagerDuty; a rule can also restart or profile the app
- A public [status page](docs/dashboard.md#public-status-page) for the uptime checks you choose
- Your own dashboards, shared with the team
- [Requests](docs/requests.md): slow endpoints and database queries, step by step, from any app that uses OpenTelemetry, also [on Vercel](docs/requests.md#a-nextjs-app-on-vercel)
- Charts of any OpenTelemetry metric your apps report, also on your own dashboards
- A service map: which app calls which app, database and outside service, and where it fails
- An [MCP endpoint](docs/agents.md) so AI agents can investigate problems, and manage alerts and processes if you allow it, with a [skill](docs/agents.md) that shows them how
- Server keys, API tokens and users managed from the dashboard
- Single sign-on (OIDC), or local logins, with admin and viewer roles, with lockout after repeated wrong passwords
- One small container, data on a volume or in [your own Postgres](docs/database.md), such as Supabase

## Quick start

You need Docker.

```sh
git clone https://github.com/hencydsouza24/procpulse.git && cd procpulse
cp .env.example .env
```

Set `PROCPULSE_PUBLIC_KEY` (any name) and `PROCPULSE_SECRET_KEY` (`openssl rand -hex 32`) in `.env`, then:

```sh
docker compose up -d --build     # or skip the build: set PROCPULSE_IMAGE=ghcr.io/hencydsouza24/procpulse:0.10.0 in .env and drop --build
docker compose run --rm procpulse node src/user.ts alice admin   # asks for a password
```

Open http://127.0.0.1:4000 and sign in. Then open **Servers**, name your machine and follow the steps: one package, four variables and one line in your PM2 config. [Connecting servers](docs/connecting-servers.md) has the details.

No server? [Deploy to Render](docs/deploying.md#render) with a free Supabase database, straight from the browser.

To monitor other machines, [deploy with HTTPS](docs/deploying.md) first.

## Guides

| Guide | Covers |
|---|---|
| [Connecting servers](docs/connecting-servers.md) | Linking PM2, naming, unlinking |
| [Deploying](docs/deploying.md) | Docker, HTTPS, Render, updates, backup and restore |
| [Database](docs/database.md) | SQLite or Postgres, Supabase, moving between them |
| [Users and security](docs/security.md) | Roles, passwords, what to protect |
| [Using the dashboard](docs/dashboard.md) | What each number means and where it comes from |
| [Requests](docs/requests.md) | Sending traces with OpenTelemetry, what is stored |
| [Agent access](docs/agents.md) | MCP setup, tools and risks |
| [Troubleshooting](docs/troubleshooting.md) | Server not appearing, login problems |
| [Development](docs/development.md) | Running from source, tests, releases, layout |

## Status

| Feature | State |
|---|---|
| Live view, charts, events, exceptions | Working |
| Login and roles | Working |
| Docker image | Working locally |
| Released image: `ghcr.io/hencydsouza24/procpulse` (amd64, arm64) | Working |
| Restart, reload, reset, start, stop, delete | Working, checked with a real PM2 |
| Server CPU, memory, disk (helper) | Working, checked with a real PM2 |
| Live logs, search, stored history | Working |
| Server keys, users, API tokens | Working |
| Alerts and uptime checks | Tested with local stand-ins, not real Slack, email or PagerDuty |
| Public status page | Working |
| Dashboards | Working |
| MCP endpoint | Tested with the official SDK client |
| Custom actions, custom metrics, CPU and heap profiling | Working, checked with a real app using `@pm2/io` |
| Requests and service map (OpenTelemetry tracing) | Working, checked with a real Express and MongoDB app |
| Requests of Next.js apps on Vercel | Checked with a real Next.js app run locally, not on Vercel itself |
| OpenTelemetry metrics | Working, checked with a real Node.js app |
| OpenTelemetry logs, for apps that PM2 does not run | Working, checked with a real app using Winston |

Tickets live in [`.scratch/procpulse/issues`](.scratch/procpulse/issues).

## How it works

The PM2 agent can be pointed at any server. It registers over HTTP, then streams process status, events and exceptions over a websocket. Procpulse implements the receiving side. The protocol is not officially documented, so it may change between PM2 releases. Tested with PM2 7.1.4.

Procpulse is not affiliated with PM2 or Keymetrics.

## License

[MIT](LICENSE)
