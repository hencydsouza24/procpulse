# procpulse-agent

Connects an app run by [PM2](https://github.com/Unitech/pm2) to [Procpulse](https://github.com/hencydsouza24/procpulse), self-hosted PM2 monitoring: requests, metrics, logs, process controls, server CPU and disk. You need a running Procpulse server and Node 22.15 or newer.

```sh
npm install procpulse-agent
```

In the app's `.env`, or in the container's environment (the **Servers** page of your Procpulse shows the values):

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

Then deploy, or run `pm2 delete` and `pm2 start` on that file. An app that already sets up its own tracing keeps it unchanged, and Procpulse gets its requests too. `PROCPULSE_OTEL=off` sends no requests or metrics.

[Full guide](https://github.com/hencydsouza24/procpulse/blob/main/docs/connecting-servers.md)
