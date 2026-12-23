# Connecting servers

Open **Servers** in the dashboard and name the server. It shows these steps with your keys filled in.

## With the package

For an app that PM2 runs, on Node 22.15 or newer. In the app's folder (use the version of your Procpulse):

```sh
npm install https://github.com/hencydsouza24/procpulse/releases/download/v0.8.0/procpulse-agent.tgz
```

In its `.env`, or in the container's environment:

```sh
PM2_PUBLIC_KEY=<public key>
PM2_SECRET_KEY=<secret key>
PM2_MACHINE_NAME=<server name>
KEYMETRICS_NODE=https://procpulse.example.com
```

In the PM2 ecosystem file, after any `node_args` already there:

```json
{ "name": "my-app", "script": "app.js", "node_args": "--import procpulse-agent" }
```

Then deploy, or run `pm2 delete` and `pm2 start` on that file. This connects PM2, sends the app's requests and metrics, and starts the [helper](#helper). The log of the app says `[procpulse] connected PM2 and started the helper`.

- **An app with its own tracing keeps it.** When its `package.json` lists the OpenTelemetry SDK, Langfuse, Sentry, Datadog, New Relic or Elastic, the package only connects PM2 and starts the helper. To send requests from such an app too, see [Requests](requests.md#the-app-already-uses-opentelemetry). `PROCPULSE_OTEL=on` or `off` overrides the check.
- **A PM2 that already reports elsewhere, such as PM2 Plus, is not switched.** Run `pm2 unlink`, then restart the app. In a container the variables decide, so there it does switch.
- Other apps under the same PM2 only need the package and the line.
- The helper comes back whenever an app with the package starts, also after you delete it.
- With the variables in its environment, PM2 6 and 7 print the secret key in their own log when they start. Keep container logs private.
- Without PM2 the package still sends requests and metrics. Set `OTEL_SERVICE_NAME` to name the app.

## Without changing an app

This gives everything except requests and OpenTelemetry metrics. Run it on each machine whose PM2 you want to watch:

```sh
pm2 link <secret key> <public key> <server name> --info-node https://procpulse.example.com
```

- Open **Servers** in the dashboard and name the server: the commands are there ready to copy. Every server gets its own key, shown once. The pair in `PROCPULSE_SECRET_KEY` and `PROCPULSE_PUBLIC_KEY` works too. Note the order: secret first.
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

## Things to know

- **A PM2 can report to one place.** Linking to Procpulse replaces an existing PM2 Plus link.
- Use HTTPS for any machine other than the Procpulse host. The secret key travels with every connection.
- Tested with PM2 7.1.4 and 6.0.14. Check your version with `pm2 -v`; `pm2 update` restarts the PM2 daemon and your apps, so plan for that.
- To reconnect after a reboot, PM2 needs `pm2 startup` and `pm2 save`. Checked by stopping PM2 and running `pm2 resurrect`, which is what the startup script does, not with a real reboot.
- A dashboard key belongs to the first server name that uses it. To rename a server, make a new key.
- Revoking a server key disconnects that server at once. The key pair from the environment can only be changed by restarting Procpulse.
