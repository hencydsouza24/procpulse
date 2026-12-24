# Agent access (MCP)

Procpulse serves the [Model Context Protocol](https://modelcontextprotocol.io/specification/2026-07-28) at `/mcp`.

1. In the dashboard open **Agent access (MCP)** and create a token. It is shown once.
2. Add it to your agent. For Claude Code:

   ```sh
   claude mcp add --transport http procpulse https://procpulse.example.com/mcp --header "Authorization: Bearer <token>"
   ```

   Other agents take the same address and header in their own MCP settings.
3. Optional: add the [skill](../skills/procpulse/SKILL.md) that teaches an agent to connect apps, investigate problems and write useful alerts:

   ```sh
   npx skills add hencydsouza24/procpulse
   ```

An agent that only knows your address can read `/llms.txt` there, which explains the rest. It is public and holds no data.

A **viewer** token can use every tool that reads. The others need an **admin** token.

| Tool | Does |
|---|---|
| `list_servers` | Servers and processes |
| `get_process` | One process with history and events |
| `recent_events` | Restarts, exceptions, alerts, actions |
| `list_issues` | Grouped exceptions |
| `search_logs` | Log lines |
| `slow_operations` | Endpoints, jobs, queries and outgoing calls with timings |
| `service_map` | Which app calls what, with failures and timings |
| `app_metrics` | Numbers apps report through OpenTelemetry, latest and over time |
| `list_traces` | Recorded requests: newest, slowest or failed |
| `get_trace` | One request, every step, and its log lines |
| `list_alerts`, `list_checks`, `list_dashboards` | What is set up; checks with their last result |
| `check_history` | Answer times and failures of one check |
| `get_dashboard` | One dashboard with its values |
| `control_process` | Admin: restart, reload, reset, start, stop, delete |
| `save_alert`, `save_check`, `save_dashboard` | Admin: add or change |
| `delete_item`, `pause_item` | Admin: delete, or silence for a while |
| `test_message` | Admin: send a test alert |

## Risks

- Logs and error messages are written by your apps, and whoever can influence them can try to instruct the agent that reads them. Give agents a **viewer** token unless they really need to change something.
- An admin token can silence your alerts, send them elsewhere, and make Procpulse connect to addresses inside your network through an uptime check.
- Webhook addresses and PagerDuty keys are never returned, only whether one is set.
- Anything a tool returns goes to your AI provider.
