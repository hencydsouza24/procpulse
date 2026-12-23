# Development

Needs Node 24, which runs the TypeScript server directly.

```sh
npm install
npm run build
npm run user -- alice admin
PROCPULSE_PUBLIC_KEY=dev PROCPULSE_SECRET_KEY=dev-secret npm start
```

## Checks

```sh
npm test
npm run typecheck
```

Tests run the real server and drive it as an agent would, replaying messages recorded from PM2 7.1.4 (`test/fixtures/agent.json`). They do not replace a run against a real PM2: that found bugs the tests missed.

To try a real agent without touching your own PM2, give it a separate home:

```sh
export PM2_HOME=$(mktemp -d)
npx pm2 start <some script>
npx pm2 link dev-secret dev test-box --info-node http://127.0.0.1:4000
# afterwards
npx pm2 unlink && npx pm2 kill
```

## Layout

| Path | Contents |
|---|---|
| `src/server.ts` | HTTP, websocket, login |
| `src/monitor.ts` | What is known about servers, processes and events |
| `src/users.ts`, `src/user.ts` | User store and command |
| `src/store.ts` | SQLite history, events, logs, profiles |
| `src/alerts.ts`, `src/mcp.ts`, `src/admin.ts` | Alerts and checks, MCP and tokens, server keys and users |
| `public/helper.mjs` | Helper run on monitored servers |
| `src/dashboards.ts`, `src/updates.ts` | Saved dashboards, new release check |
| `web/api/` | Requests: one hook per read (`queries.ts`) and per change (`mutations.ts`) |
| `web/pages/` | One file per address, listed in `web/router.tsx` |
| `web/components/` | Atoms, molecules, organisms and templates, built on [Astryx](https://github.com/meta/astryx) |
| `web/stores/`, `web/hooks/` | App-wide state (Zustand), state kept in the address (nuqs) |

To work on the UI with live reload, run `npm start`, then `npx vite web` in a second terminal.

Follow `AGENTS.md` for UI work.

## Releasing

Push a tag such as `v0.1.0`. The `release` workflow tests, publishes amd64 and arm64 images to `ghcr.io/hencydsouza24/procpulse`, and creates a GitHub release.
