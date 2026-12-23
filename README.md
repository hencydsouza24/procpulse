# Procpulse

Self-hosted PM2 monitoring. Spec and tickets: `.scratch/procpulse/`.

## Run

Needs Node 24.

```sh
npm install
npm run build
npm run user -- <name> admin        # asks for a password (12+ characters)
PROCPULSE_PUBLIC_KEY=<any> PROCPULSE_SECRET_KEY=<long random> npm start
```

Listens on 127.0.0.1:4000 unless `HOST` is set. Re-run `npm run user` to reset a password or change a role.

## Connect a PM2

```sh
pm2 link <secret> <public> <server-name> --info-node http://127.0.0.1:4000
```

`pm2 unlink` disconnects. Linking replaces any existing PM2 Plus link on that machine.

Tested with pm2 7.1.4.

## Docker

```sh
cp .env.example .env                 # fill in the two keys
docker compose up -d --build         # 127.0.0.1:4000, data in the procpulse-data volume
docker compose run --rm procpulse node src/user.ts <name> admin
```

For HTTPS on a real server set `PROCPULSE_DOMAIN` and `PROCPULSE_PUBLIC_URL` in `.env`, point DNS at it, then `docker compose --profile https up -d`. `docker compose down -v` deletes the data.

## Release

Push a tag like `v0.1.0`. `.github/workflows/release.yml` runs tests, publishes amd64 and arm64 images to `ghcr.io/<owner>/<repo>` and creates a GitHub release. Set `PROCPULSE_IMAGE` to that image and use `docker compose pull` to deploy it.
