# Procpulse: spec

Status: approved 2026-12-23

## Problem Statement
PM2 Plus keeps logs, alerts, uptime checks, tracing and profiling behind its Enterprise tier and caps processes and history on cheaper plans. I want to watch and control my PM2 apps without paying for that.

## Solution
Procpulse: a self-hosted dashboard on its own small server. The official PM2 agent on each app server reports to it. A small helper of ours adds the controls the agent refuses (start, stop, delete).

## User Stories
1. As an admin, I want to connect a server with one command, so that my apps appear without code changes.
2. As a viewer, I want every process on every server with status, CPU, memory, uptime and restart count, so that I see health at a glance.
3. As a viewer, I want server CPU, memory and disk, so that I can tell an app problem from a machine problem.
4. As an admin, I want to restart and reload a process, so that I can recover it without SSH.
5. As an admin, I want to start, stop and delete a process, so that I have full control.
6. As an admin, I want confirmation before stop and delete, so that a misclick does not take production down.
7. As an admin, I want every control action recorded with who and when, so that I can explain an outage.
8. As a viewer, I want live logs per process, so that I can watch a problem happen.
9. As a viewer, I want to search stored logs, so that I can investigate after the fact.
10. As a viewer, I want CPU, memory and restart charts over 30 days, so that I can spot leaks and trends.
11. As a viewer, I want restart and deploy events on a timeline, so that I can link changes to failures.
12. As an admin, I want alerts when a process stops, restarts repeatedly or passes a CPU or memory limit, so that I act early.
13. As an admin, I want an alert when a server goes silent, so that a dead machine is noticed.
14. As an admin, I want HTTP and TCP uptime checks, so that I know when a running app stops answering.
15. As an admin, I want alerts in Slack or to a webhook, with a recovery message and a cooldown, so that they stay useful.
16. As a developer, I want exceptions grouped with stack trace, count and nearby logs, so that I fix the frequent ones first.
17. As a developer, I want my custom app metrics charted and alertable, so that I watch what matters to my product.
18. As a developer, I want slow requests traced, so that I know where time goes.
19. As a developer, I want to see which services an app calls, so that I find the slow dependency.
20. As a developer, I want CPU and heap profiles on demand, so that I can chase leaks and hotspots.
21. As an admin, I want team logins with admin and viewer roles, so that not everyone can stop apps.
22. As an admin, I want to revoke a server's keys, so that a retired or leaked server cannot report.

## Implementation Decisions
- One Node + TypeScript service: agent endpoint, UI API, live push, alert and uptime runner. SQLite file (1-5 app servers).
- Hosted on a separate small server with a domain and HTTPS.
- UI in React with Astryx, following AGENTS.md.
- Helper runs under PM2 on each app server, uses PM2's programmatic API, connects outward, accepts only start, stop and delete (never shell commands), and cannot stop or delete itself.
- Login on every page and API call; first account created from the command line. Server key pairs are revocable.
- Alert channels: Slack webhook and generic webhook.
- Logs and stack traces may hold secrets or personal data: logged-in users only, deleted after 30 days.
- Name: Procpulse.
- Dashboards are very detailed and information-dense: server health, per-process metrics, charts, events and errors, not a single table.


Stories 16-20 may need @pm2/io added to the app. Verify per feature before promising it. If a real agent cannot be made to connect, stop and reconsider the approach (alternatives: fork pm2.web, or use ezpm2gui).

## Testing Decisions
- One main seam: a fake agent talks to the running server as the real one would; tests check what the UI API returns and what notifications are sent. Fake messages are recorded from a real agent.
- Test external behavior only.
- One live run with a real agent per stage. Recorded-message tests alone do not prove integration.

## Out of Scope
- Deploying apps or registering new ones from the UI.
- Billing, plans, multi-company tenancy.
- Email and WhatsApp alerts.

## Further Notes
Order: live view and control, then history and alerts, then errors and custom metrics, then deep debugging.
