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
TEST_DATABASE_URL=postgres://postgres:pw@127.0.0.1:5432/postgres npm test   # the same tests on Postgres; each makes and drops its own database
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
| `src/app.ts`, `src/index.ts` | Builds every module and starts the server |
| `src/config/` | Everything read from the environment |
| `src/routes/index.ts` | Every API address, and who may use it |
| `src/modules/<feature>/` | One folder per feature: `*.service.ts` does the work, `*.controller.ts` answers requests |
| `src/modules/monitor/`, `src/modules/store/` | What servers report now, and the history of it |
| `src/modules/db/` | The one way to the database. Write each query once, so that it runs in SQLite and in Postgres; tables are in `schema.ts` |
| `src/user.ts` | Command that adds a user |
| `public/helper.mjs` | Helper run on monitored servers |
| `skills/` | The skill for AI agents. Installed from `main`, so it must match the latest release |
| `agent/` | The `procpulse-agent` package. Its version must match the release; the release workflow publishes it on npm. The helper is copied in when it is packed |
| `web/api/` | Requests: one hook per read (`queries.ts`) and per change (`mutations.ts`) |
| `web/pages/` | One file per address, listed in `web/router.tsx` |
| `web/components/` | Atoms, molecules, organisms and templates, built on [Astryx](https://github.com/meta/astryx) |
| `web/stores/`, `web/hooks/` | App-wide state (Zustand), state kept in the address (nuqs) |

To work on the UI with live reload, run `npm start`, then `npx vite web` in a second terminal.

Follow `AGENTS.md` for UI work.

## Releasing

Push a tag such as `v0.1.0`. The `release` workflow tests, publishes amd64 and arm64 images to `ghcr.io/hencydsouza24/procpulse`, creates a GitHub release and publishes `procpulse-agent` on npm. With the `RENDER_DEPLOY_HOOK` secret it also [deploys to Render](deploying.md#deploy-every-new-release). Set the same version in `package.json` and `agent/package.json` first; npm never accepts a version twice.

npm publishing uses a trusted publisher instead of a token: repository `hencydsouza24/procpulse`, workflow `release.yml`, with `npm publish` allowed, in the package settings on npmjs.com.

## Motion

Transitions live in `web/theme/motion.css`, adapted from [transitions.dev](https://transitions.dev) and timed with the Astryx duration and easing tokens. Astryx animates its own menus, dialogs and tabs. Each one shows a change (where you went, what updated, what failed), so do not add one only for decoration, and give every new one a `prefers-reduced-motion` path.
