# Procpulse

Self-hosted monitoring for [PM2](https://github.com/Unitech/pm2). Your servers report to a dashboard you run, using the agent that already ships with PM2. No changes to your apps, no paid plan.

![Overview: server health, process table with trends, recent events](docs/images/overview.png)

> **Early.** Monitoring works. Alerts, stored history and process controls are not built yet. See [Status](#status).

## What you get today

- Every server and process in one place: status, CPU, memory, restarts, uptime
- Server load, total memory, Node and PM2 versions
- Per-process charts: CPU, memory, restarts, heap, event loop latency, active handles and requests
- Restart events and uncaught exceptions with stack traces
- Single sign-on (OIDC), or local logins, with admin and viewer roles, with lockout after repeated wrong passwords
- One small container, data on a volume

## Quick start

You need Docker.

```sh
git clone https://github.com/hencydsouza24/procpulse.git && cd procpulse
cp .env.example .env
```

Set `PROCPULSE_PUBLIC_KEY` (any name) and `PROCPULSE_SECRET_KEY` (`openssl rand -hex 32`) in `.env`, then:

```sh
docker compose up -d --build     # or skip the build: set PROCPULSE_IMAGE=ghcr.io/hencydsouza24/procpulse:0.2.0 in .env and drop --build
docker compose run --rm procpulse node src/user.ts alice admin   # asks for a password
```

Open http://127.0.0.1:4000 and sign in. Then connect a PM2 on the same machine:

```sh
pm2 link <secret key> <public key> my-server --info-node http://127.0.0.1:4000
```

To monitor other machines, [deploy with HTTPS](docs/deploying.md) first.

## Guides

| Guide | Covers |
|---|---|
| [Connecting servers](docs/connecting-servers.md) | Linking PM2, naming, unlinking |
| [Deploying](docs/deploying.md) | Docker, HTTPS, updates, backup and restore |
| [Users and security](docs/security.md) | Roles, passwords, what to protect |
| [Using the dashboard](docs/dashboard.md) | What each number means and where it comes from |
| [Troubleshooting](docs/troubleshooting.md) | Server not appearing, login problems |
| [Development](docs/development.md) | Running from source, tests, releases, layout |

## Status

| Feature | State |
|---|---|
| Live view, charts, events, exceptions | Working |
| Login and roles | Working |
| Docker image | Working locally |
| Released image: `ghcr.io/hencydsouza24/procpulse` (amd64, arm64) | Working |
| Server CPU % and disk usage | Planned (needs the helper) |
| Restart, reload, start, stop, delete | Planned |
| Live logs, log search | Planned |
| Stored history (today: last hour, in memory) | Planned |
| Alerts (Slack, webhook), uptime checks | Planned |
| Custom metrics, tracing, profiling | Planned |

Tickets live in [`.scratch/procpulse/issues`](.scratch/procpulse/issues).

## How it works

The PM2 agent can be pointed at any server. It registers over HTTP, then streams process status, events and exceptions over a websocket. Procpulse implements the receiving side. The protocol is not officially documented, so it may change between PM2 releases. Tested with PM2 7.1.4.

Procpulse is not affiliated with PM2 or Keymetrics.

## License

[MIT](LICENSE)
