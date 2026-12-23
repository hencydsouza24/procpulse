# Connecting servers

Run this on each machine whose PM2 you want to watch:

```sh
pm2 link <secret key> <public key> <server name> --info-node https://procpulse.example.com
```

- Open **Servers** in the dashboard and name the server: it gives you the commands ready to copy, and shows when each part has connected. Every server gets its own key, shown once. The pair in `PROCPULSE_SECRET_KEY` and `PROCPULSE_PUBLIC_KEY` works too. Note the order: secret first.
- Give every machine a **different** server name. Two machines with the same name overwrite each other.
- The server appears within about 15 seconds.

Disconnect with `pm2 unlink`.

## Helper

PM2's own agent cannot stop, delete or configure processes, or report host CPU and disk. The helper does. After `pm2 link`, on the same machine (Node 22 or newer):

```sh
curl -fsSL https://procpulse.example.com/helper.mjs -o ~/procpulse-helper.mjs
pm2 start ~/procpulse-helper.mjs --name procpulse-helper
```

It reads the address and keys that `pm2 link` saved, only connects outward, and only runs `pm2 stop`, `pm2 delete`, `pm2 scale` and `pm2 restart` with a fixed list of options. When a new Procpulse brings a new helper, **Servers** marks it out of date and gives you the update command. Read the file before running it: it has the same rights over PM2 as you do.

## PM2 in a container

Set these for the container instead of running `pm2 link`, and recreate it:

```sh
PM2_PUBLIC_KEY=<public key>
PM2_SECRET_KEY=<secret key>
PM2_MACHINE_NAME=<server name>
KEYMETRICS_NODE=https://procpulse.example.com
```

For the helper, copy `helper.mjs` into the image and add it to your ecosystem file, so it comes back with every deploy:

```json
{ "name": "procpulse-helper", "script": "helper.mjs", "env": { "PM2_BIN": "/app/node_modules/.bin/pm2" } }
```

`PM2_BIN` is only needed when PM2 is not installed globally.

## Things to know

- **A PM2 can report to one place.** Linking to Procpulse replaces an existing PM2 Plus link.
- Use HTTPS for any machine other than the Procpulse host. The secret key travels with every connection.
- Tested with PM2 7.1.4 and 6.0.14. Check your version with `pm2 -v`; `pm2 update` restarts the PM2 daemon and your apps, so plan for that.
- To reconnect after a reboot, PM2 needs `pm2 startup` and `pm2 save`. Checked by stopping PM2 and running `pm2 resurrect`, which is what the startup script does, not with a real reboot.
- A dashboard key belongs to the first server name that uses it. To rename a server, make a new key.
- Revoking a server key disconnects that server at once. The key pair from the environment can only be changed by restarting Procpulse.
