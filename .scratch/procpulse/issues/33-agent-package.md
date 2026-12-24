# 33 One package turns everything on

Status: done

Replace the helper script as the main way in. Under PM2, one npm package gives requests, metrics, monitoring and controls, with the same variables PM2 uses.

- [x] Installs from the GitHub release; no npm account needed
- [x] Reads PM2's own variables from the environment, a .env file, or what pm2 link saved
- [x] Links PM2 and keeps one helper running, without keeping a dead container alive
- [x] Leaves an app's own tracing alone
- [x] Never switches a linked PM2 to another address by itself, and never sends to PM2 Plus
- [x] Checked with PM2 7.1.4 on macOS and PM2 6.0.14 in a node:24.13.0 container
- [x] Published on npm, and by the release workflow from 0.8.1
