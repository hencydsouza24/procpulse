# Users and security

## Users

```sh
docker compose run --rm procpulse node src/user.ts <name> <admin|viewer>
# from source: npm run user -- <name> <admin|viewer>
```

Running it again for the same name resets the password and role. There is no command to delete a user yet.

- **viewer** sees the dashboard.
- **admin** can also list users. Process controls, once built, will be admin only.

Passwords need 12 or more characters and are stored as salted scrypt hashes. Five wrong attempts for a name lock it for 15 minutes. Behind a reverse proxy all requests share one address, so anyone can trigger that lock for a known name.

Sessions last 7 days and end when the server restarts.

## What to protect

- **Exception stacks and source context** can contain secrets or personal data. Give logins only to people who may see it.
- **The agent key pair** lets a holder send fake data. Keep it out of version control.
- **Always use HTTPS** between machines.
- `/api/node/verifyPM2` and `/agent` are reachable without login, protected by the key pair. The static page files are public and contain no data.
