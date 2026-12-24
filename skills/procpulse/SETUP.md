# Setting up

## Connect an app that PM2 runs

Needs Node 22.15 or newer, and the user's Procpulse address.

1. **Keys.** Ask the user to open **Servers** in Procpulse, name the machine and give the values. Each machine gets its own name and key pair.
2. **Package.** In the app's folder: `npm install procpulse-agent`
3. **Variables.** Where the app already keeps its secrets, an ignored `.env` or the container's environment:

   ```sh
   PM2_PUBLIC_KEY=
   PM2_SECRET_KEY=
   PM2_MACHINE_NAME=
   KEYMETRICS_NODE=https://their-procpulse-address
   ```

   Done when `git check-ignore .env` confirms the file is ignored, or the values live only in the environment.
4. **PM2 config.** Add `--import procpulse-agent` to the end of the app's `node_args`, keeping what is there.
5. **Restart.** `pm2 delete` and `pm2 start` on that file, or a deploy: a plain `pm2 restart` keeps the old arguments. This interrupts the app, so agree on the moment with the user.
6. **Check.** The app's log says `[procpulse] connected PM2 and started the helper`, and the server is online under **Servers** or in `list_servers` within a minute.

An app with its own tracing (OpenTelemetry SDK, Langfuse, Sentry, Datadog, New Relic, Elastic) keeps it unchanged, and Procpulse gets its requests too, with nothing to set up. For an app without PM2, such as Next.js on Vercel, read https://github.com/hencydsouza24/procpulse/blob/main/docs/requests.md

When the server does not appear, read https://github.com/hencydsouza24/procpulse/blob/main/docs/troubleshooting.md

## Connect yourself

The user creates a token under **Agent access (MCP)** in Procpulse: **viewer** for investigating, **admin** only to control processes or change alerts, checks and dashboards. Then they run, in their own terminal so the token stays out of the conversation:

```sh
claude mcp add --transport http procpulse https://their-procpulse-address/mcp --header "Authorization: Bearer <token>"
```

Other agents take the same address and header in their own MCP settings. Done when `list_servers` answers.
