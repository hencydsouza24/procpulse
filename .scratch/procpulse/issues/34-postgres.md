# 34 External database

Status: in progress

Setting `DATABASE_URL` stores everything in Postgres (Supabase, Neon, RDS or your own), so no volume is needed. SQLite stays the default and works as before.

Seams under test: the HTTP API and agent websocket (the whole suite runs on both databases), the store functions, and the database layer for outages and bad rows.

- [ ] Every query runs on SQLite and Postgres; the full suite passes on both
- [ ] Own `procpulse` schema: no clash with other tables, not offered by Supabase's public API
- [ ] Encrypted by default over the internet; the address and password are never printed
- [ ] An outage loses nothing up to a limit, answers 503, and recovers by itself
- [ ] A SQLite database from 0.8.1 opens and keeps its data
- [ ] A command copies a SQLite file into an empty Postgres
- [ ] CI runs the suite on Postgres too
- [ ] README and docs: setup, Supabase address, space needed, backups
