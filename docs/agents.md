# Agent access (MCP)

Procpulse serves the [Model Context Protocol](https://modelcontextprotocol.io/specification/2026-07-28) at `/mcp`.

1. In the dashboard open **Agent access (MCP)** and create a token. It is shown once.
2. Add it to your agent. For Claude Code:

   ```sh
   claude mcp add --transport http procpulse https://procpulse.example.com/mcp --header "Authorization: Bearer <token>"
   ```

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
| `control_process` | Restart, reload, reset, start, stop, delete (admin token) |

## Risks

- Logs and error messages are written by your apps, and whoever can influence them can try to instruct the agent that reads them. Give agents a **viewer** token unless they really need to control processes.
- Anything a tool returns goes to your AI provider.
