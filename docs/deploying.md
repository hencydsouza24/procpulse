# Deploying

Use a small server of its own. If Procpulse shares a machine with your apps, it goes down when they do.

## HTTPS with the included Caddy

1. Point a DNS name at the server and open ports 80 and 443.
2. In `.env`:

   ```sh
   PROCPULSE_DOMAIN=procpulse.example.com
   PROCPULSE_PUBLIC_URL=https://procpulse.example.com
   ```
3. `docker compose --profile https up -d --build`

Caddy gets the certificate and forwards websockets. `PROCPULSE_PUBLIC_URL` matters: agents are told to connect to this address, and it marks the login cookie as secure.

The HTTPS profile has had a configuration check only; it has not been run against a real domain yet.

If you already run a reverse proxy, skip the profile, forward to `127.0.0.1:4000` with websocket upgrade enabled, and set `PROCPULSE_PUBLIC_URL`.

## Render

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/hencydsouza24/procpulse)

Runs the released image, with the data in your own [Postgres](database.md), such as Supabase. No shell or disk needed.

1. Press the button and paste your database address as `DATABASE_URL`. From Supabase, use the [Session pooler](database.md#supabase) one: another address may not be reachable.
2. When it is live, open the service's **Environment** page and copy `PROCPULSE_ADMIN_PASSWORD`.
3. Open the service's address, sign in as `admin` and set your own password under **Users**. The variable does nothing once a user exists, so you can delete it.

Things to know:

- Choose the region closest to your database. Every page waits for it.
- **The free plan sleeps** after 15 minutes without incoming traffic. A connected server keeps it awake, but while it sleeps no uptime check or alert runs. Use a paid plan when you depend on alerts.
- The free plan blocks the usual email ports (25, 465 and 587). Use a webhook, or a mail server on another port.
- Render sets the public address by itself. With your own domain, set `PROCPULSE_PUBLIC_URL`.
- History is kept for 7 days; change `PROCPULSE_RETENTION_DAYS` when your database has room.

### Deploy every new release

Render does not notice new images by itself. The release workflow of this repository can tell it:

1. In Render, open the service's **Settings** and copy the **Deploy Hook** address. Anyone who has it can deploy, so treat it as a password.
2. In GitHub, add it as an Actions secret named `RENDER_DEPLOY_HOOK`, or run `gh secret set RENDER_DEPLOY_HOOK` and paste it.

Each release then deploys its exact version. If you do not own the repository, use **Manual Deploy**, **Deploy latest reference** in Render instead.

## Vercel

Vercel cannot run Procpulse: servers and alerts need connections and timers that never stop, and it ends both after some minutes. An app on Vercel can [send its requests](requests.md#a-nextjs-app-on-vercel) to a Procpulse that runs elsewhere.

## Settings

| Variable | Default | Meaning |
|---|---|---|
| `PROCPULSE_PUBLIC_KEY` | required | Key agents present |
| `PROCPULSE_SECRET_KEY` | required | Secret agents present |
| `PROCPULSE_PUBLIC_URL` | from the request | Address agents connect to |
| `PROCPULSE_DOMAIN` | `localhost` | Name Caddy serves |
| `PROCPULSE_PORT` | `4000` | Local port published by compose |
| `PROCPULSE_IMAGE` | `procpulse:local` | Image to run |
| `PROCPULSE_ADMIN_PASSWORD` | none | Creates the user `admin` with it when there are no users yet |
| `DATABASE_URL` | a SQLite file on the volume | Keep everything in [Postgres](database.md) instead |
| `PROCPULSE_RETENTION_DAYS` | `30` | How long samples, events, logs and profiles are kept |

## Updating

```sh
git pull && docker compose up -d --build
```

With a released image, set `PROCPULSE_IMAGE` and run `docker compose pull && docker compose up -d`.

A restart signs everyone out. History, users, keys and rules are kept.

## Volumes, backup and restore

With `DATABASE_URL` set, the data is in Postgres and `procpulse-data` stays unused: see [Database](database.md#backup).

| Volume | Holds |
|---|---|
| `procpulse-data` | Database: users, keys, rules, history, logs |
| `caddy-data`, `caddy-config` | Certificates |

Back up (stop first: copying a database that is being written can corrupt the copy):

```sh
docker compose stop procpulse
docker compose run --rm -T procpulse cat /data/procpulse.db > procpulse-backup.db
docker compose start procpulse
```

Restore:

```sh
docker compose stop procpulse
docker compose run --rm -T procpulse sh -c 'cat > /data/procpulse.db' < procpulse-backup.db
docker compose start procpulse
```

The backup holds password hashes, webhook addresses and your apps' logs. Store it somewhere private. `docker compose down -v` **deletes** all volumes.
