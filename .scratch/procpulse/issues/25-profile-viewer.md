# 25: Profiles in the browser

**What to build:** Read a CPU or heap profile without downloading it.

**Status:** ready-for-agent

- [x] Flame chart
- [x] Delete a profile
- [x] Memory snapshot, if the agent supports it: it does not. `@pm2/io` 6.1.0 offers `km:heapdump` but does not wait for the snapshot, so it always sends 0 bytes (reproduced on Node 24.22.3, 2026-12-23)
