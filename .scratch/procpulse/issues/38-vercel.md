# 38 Vercel

Status: done on branch `vercel-apps`, not checked on Vercel itself

Vercel cannot run the server: it ends connections after 5 to 30 minutes, and its instances do not share memory, while Procpulse needs lasting connections, one shared state and timers. Source: vercel.com/docs/functions/websockets and /limitations, read 2026-12-24.

Decided 2026-12-24: apps on Vercel send their traces to Procpulse. The server needed no change.

- [x] Setup steps on **Servers** and **Requests**, and in the docs
- [x] A real Next.js 16.5 app, run locally: requests, a failure, an outgoing call, a parent step that never arrives, Vercel's collector on, variables missing
- [ ] A real deployment on Vercel
