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
