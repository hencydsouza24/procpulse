# Users and security

## Users

```sh
docker compose run --rm procpulse node src/user.ts <name> <admin|viewer>
# from source: npm run user -- <name> <admin|viewer>
```

Running it again for the same name resets the password and role. Admins can also add, change and delete users under **Users** in the dashboard.

- **viewer** sees the dashboard.
- **admin** can also control processes, run custom actions and profiles, and manage users, server keys, API tokens, alerts and checks.

Passwords need 12 or more characters and are stored as salted scrypt hashes. Five wrong attempts for a name lock it for 15 minutes. Behind a reverse proxy all requests share one address, so anyone can trigger that lock for a known name.

Sessions last 7 days and end when the server restarts.

## Single sign-on (OIDC)

Procpulse can sign people in through any OpenID Connect provider, so it needs no passwords of its own.

1. Register a client with your provider. Redirect address: `<PROCPULSE_PUBLIC_URL>/api/oidc/callback`.
2. Set in `.env`:

   ```sh
   PROCPULSE_PUBLIC_URL=https://procpulse.example.com
   PROCPULSE_OIDC_ISSUER=https://auth.example.com
   PROCPULSE_OIDC_CLIENT_ID=procpulse
   PROCPULSE_OIDC_CLIENT_SECRET=<the client secret>
   PROCPULSE_OIDC_ADMINS=you@example.com
   PROCPULSE_OIDC_VIEWERS=teammate@example.com,other@example.com
   ```
3. Restart Procpulse.

Only emails on one of the two lists get in; with both empty nobody does. The password form is shown only if local users exist. Signing out ends the Procpulse session, not the one at your provider.

### tinyauth

Add to the tinyauth service, then restart it:

```yaml
TINYAUTH_OIDC_CLIENTS_PROCPULSE_NAME: Procpulse
TINYAUTH_OIDC_CLIENTS_PROCPULSE_CLIENTID: procpulse
TINYAUTH_OIDC_CLIENTS_PROCPULSE_CLIENTSECRET: <openssl rand -hex 32>
TINYAUTH_OIDC_CLIENTS_PROCPULSE_TRUSTEDREDIRECTURIS: https://procpulse.example.com/api/oidc/callback
```

## What to protect

- **Exception stacks and source context** can contain secrets or personal data. Give logins only to people who may see it.
- **A server key** lets a holder send fake data as any server name. Keep it out of version control, and revoke it if it leaks.
- **An admin API token** can stop and delete processes. See [Agent access](agents.md).
- **Uptime checks** make Procpulse connect to any address an admin enters, including internal ones.
- **Logs** are stored in the database and may hold secrets your apps print.
- **Always use HTTPS** between machines.
- `/api/node/verifyPM2` and `/agent` are reachable without login, protected by the key pair. The static page files are public and contain no data.
