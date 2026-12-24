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

## Settings

| Variable | Default | Meaning |
|---|---|---|
| `PROCPULSE_PUBLIC_KEY` | required | Key agents present |
| `PROCPULSE_SECRET_KEY` | required | Secret agents present |
| `PROCPULSE_PUBLIC_URL` | from the request | Address agents connect to |
| `PROCPULSE_DOMAIN` | `localhost` | Name Caddy serves |
| `PROCPULSE_PORT` | `4000` | Local port published by compose |
| `PROCPULSE_IMAGE` | `procpulse:local` | Image to run |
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
