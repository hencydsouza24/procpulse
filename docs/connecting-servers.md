# Connecting servers

Run this on each machine whose PM2 you want to watch:

```sh
pm2 link <secret key> <public key> <server name> --info-node https://procpulse.example.com
```

- The keys are `PROCPULSE_SECRET_KEY` and `PROCPULSE_PUBLIC_KEY` from the Procpulse server. Note the order: secret first.
- Give every machine a **different** server name. Two machines with the same name overwrite each other.
- The server appears within about 15 seconds.

Disconnect with `pm2 unlink`.

## Things to know

- **A PM2 can report to one place.** Linking to Procpulse replaces an existing PM2 Plus link.
- Use HTTPS for any machine other than the Procpulse host. The secret key travels with every connection.
- Tested with PM2 7.1.4. Check your version with `pm2 -v`; `pm2 update` restarts the PM2 daemon and your apps, so plan for that.
- Whether the link survives a reboot with your `pm2 startup` setup has not been tested yet. Check after the next reboot.
- All servers share one key pair. To revoke a server, change the keys and link the others again.
