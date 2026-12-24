# 38 Vercel

Status: needs a decision

Vercel cannot run the server: it ends connections after 5 to 30 minutes, and its instances do not share memory, while Procpulse needs lasting connections, one shared state and timers. Source: vercel.com/docs/functions/websockets and /limitations, read 2026-12-24.

Possible instead: only the dashboard on Vercel in front of a server elsewhere, or apps on Vercel sending their traces to Procpulse.

- [ ] Decide which of the two is wanted
