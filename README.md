# Procpulse

Self-hosted PM2 monitoring. Spec and tickets: `.scratch/procpulse/`.

## Run

Needs Node 24.

```sh
npm install
npm run build
PROCPULSE_PUBLIC_KEY=<any> PROCPULSE_SECRET_KEY=<long random> npm start
```

Listens on 127.0.0.1:4000 only (no login yet).

## Connect a PM2

```sh
pm2 link <secret> <public> <server-name> --info-node http://127.0.0.1:4000
```

`pm2 unlink` disconnects. Linking replaces any existing PM2 Plus link on that machine.

Tested with pm2 7.1.4.
