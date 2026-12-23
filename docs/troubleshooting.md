# Troubleshooting

## The server does not appear

1. On the monitored machine, read `~/.pm2/agent.log`.
2. `unknown key` or HTTP 401: the keys do not match. `pm2 link` takes the **secret** key first.
3. `Invalid URL` or connecting to the wrong host: set `PROCPULSE_PUBLIC_URL` to the address agents can reach.
4. Connection refused: check DNS, firewall and that the container is healthy (`docker compose ps`).
5. Link again: `pm2 unlink`, then `pm2 link ...`.

## Server shows offline

The websocket closed. Check the machine and its PM2 daemon. The values shown are the last received.

## Two machines show as one

They were linked with the same server name. Link one again with a different name.

## Cannot sign in

- "too many attempts": wait 15 minutes or restart the server.
- Forgot a password: run the user command again with the same name.
- With `PROCPULSE_PUBLIC_URL` set to `https://`, the browser keeps the login cookie only over HTTPS.

## Server logs

`docker compose logs -f procpulse`
