# Glossary

- **Server**: a machine whose PM2 reports to Procpulse, known by its link name.
- **Agent**: PM2's own reporting process. It sends data and accepts restart, reload, reset and custom actions.
- **Helper**: our script on a server. It stops and deletes processes and reports host CPU, memory and disk.
- **Process**: one PM2 entry, known by server, PM2 id and name.
- **Event**: something that happened: a process event, exception, control action or alert.
- **Issue**: exceptions grouped by process, message shape and top stack frame.
- **Rule**: a condition that raises an alert. **Check**: an HTTP or TCP probe run by Procpulse.
