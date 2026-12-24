# Database

Procpulse stores everything in one SQLite file on its volume. That needs no setup and is the fastest choice.

Use Postgres instead when the container has no lasting disk, or when you want managed backups. Set one variable:

```sh
DATABASE_URL=postgres://user:password@host:5432/database
```

Then create your login as before (`node src/user.ts`). The volume is no longer used.

- Procpulse makes its own schema, `procpulse`, and touches nothing else. The user needs permission to create it.
- Over the internet the connection is encrypted. Add `?sslmode=verify-full` to also check the server's certificate, or `?sslmode=disable` for a server on your own network without encryption. A host name without a dot, such as `postgres` in Docker, counts as your own network.
- Put the database near Procpulse. Every page waits for it.
- Run one Procpulse per database. Live connections and logins are kept in memory.

## Supabase

1. In your project, open **Connect** and copy the **Session pooler** address. The direct address only works over IPv6 unless you buy the IPv4 add-on.
2. Replace the password placeholder. Write special characters percent-encoded, for example `@` as `%40`.
3. Set it as `DATABASE_URL`.

Supabase does not offer the `procpulse` schema through its public API. Do not add it to **Exposed schemas**: it holds password hashes, webhook addresses and logs.

To check the certificate, download it from the database settings, mount it in the container and add `?sslmode=verify-full&sslrootcert=/path/to/file.crt`.

## Space

Each app adds a row about every 10 seconds, so 20 apps make about 170,000 rows a day before logs and requests. A small free database fills quickly. Lower `PROCPULSE_RETENTION_DAYS` (30) and watch the size:

```sql
SELECT pg_size_pretty(sum(pg_total_relation_size(oid))) FROM pg_class WHERE relnamespace = 'procpulse'::regnamespace AND relkind = 'r';
```

## When the database is down

Live status keeps working for whoever is connected, but pages with history, and logging in, answer that the database is not answering. New data waits in memory, up to 100,000 rows, and is stored when the database is back. A restart in between loses it.

## Moving from SQLite

The Postgres database must not hold Procpulse data yet. Stop Procpulse, back up the file, set `DATABASE_URL` in `.env`, then:

```sh
docker compose stop procpulse
docker compose run --rm procpulse node src/copy.ts /data/procpulse.db
docker compose up -d
```

It copies users, keys, rules, dashboards and history, and checks that every row arrived. To go back, clear `DATABASE_URL`: the file is still there, without what came after.

## Backup

Use your provider's backups, or `pg_dump --schema=procpulse "$DATABASE_URL"`. The backup holds password hashes, webhook addresses and your apps' logs, so store it somewhere private.
