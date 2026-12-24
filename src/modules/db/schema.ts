// Every table. Types are written the SQLite way; the Postgres driver translates them.
import type { Driver } from './db.service.ts'

const CREATE = `
  CREATE TABLE IF NOT EXISTS samples (server TEXT, pid INTEGER, name TEXT, at INTEGER, cpu REAL, memory REAL, restarts INTEGER, metrics TEXT);
  CREATE INDEX IF NOT EXISTS samples_key ON samples (server, pid, name, at);
  CREATE TABLE IF NOT EXISTS events (at INTEGER, server TEXT, process TEXT, pid INTEGER, type TEXT, message TEXT, stack TEXT, fingerprint TEXT);
  CREATE INDEX IF NOT EXISTS events_at ON events (at);
  CREATE TABLE IF NOT EXISTS logs (id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER, server TEXT, process TEXT, pid INTEGER, stream TEXT, line TEXT);
  CREATE INDEX IF NOT EXISTS logs_key ON logs (server, pid, id);
  -- Per-minute sums, because scanning 30 days of samples takes seconds.
  CREATE TABLE IF NOT EXISTS process_minutes (at INTEGER, server TEXT, pid INTEGER, name TEXT, cpu REAL, memory REAL, online INTEGER, n INTEGER, PRIMARY KEY (at, server, pid, name)) WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS host_minutes (at INTEGER, server TEXT, cpu REAL, memory REAL, disk REAL, n INTEGER, PRIMARY KEY (at, server)) WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS log_minutes (at INTEGER, stream TEXT, n INTEGER, PRIMARY KEY (at, stream)) WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS log_apps (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE);
  CREATE TABLE IF NOT EXISTS profiles (id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER, server TEXT, process TEXT, type TEXT, data TEXT);

  CREATE TABLE IF NOT EXISTS alert_rules (id INTEGER PRIMARY KEY, name TEXT, type TEXT, threshold REAL, cooldown REAL, webhook TEXT);
  CREATE TABLE IF NOT EXISTS uptime_checks (id INTEGER PRIMARY KEY, name TEXT, kind TEXT, target TEXT, interval REAL, timeout REAL, webhook TEXT);
  CREATE TABLE IF NOT EXISTS check_samples (check_id INTEGER, at INTEGER, ok INTEGER, latency REAL);
  CREATE INDEX IF NOT EXISTS check_samples_key ON check_samples (check_id, at);

  CREATE TABLE IF NOT EXISTS operations (at INTEGER, service TEXT, kind TEXT, name TEXT, step INTEGER, n INTEGER, failed INTEGER, total REAL, PRIMARY KEY (at, service, kind, name, step)) WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS traces (id TEXT PRIMARY KEY, at INTEGER, service TEXT, name TEXT, duration REAL, failed INTEGER, steps INTEGER, spans TEXT);
  CREATE INDEX IF NOT EXISTS traces_at ON traces (at);
  CREATE TABLE IF NOT EXISTS answered_by (caller TEXT, host TEXT, service TEXT, at INTEGER, PRIMARY KEY (caller, host, service)) WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS metric_series (id INTEGER PRIMARY KEY AUTOINCREMENT, service TEXT, name TEXT, unit TEXT, kind TEXT, labels TEXT, UNIQUE (service, name, labels));
  CREATE TABLE IF NOT EXISTS metric_points (series INTEGER, at INTEGER, total REAL, n INTEGER, PRIMARY KEY (series, at)) WITHOUT ROWID;

  CREATE TABLE IF NOT EXISTS users (name TEXT PRIMARY KEY, salt BLOB NOT NULL, hash BLOB NOT NULL, role TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS sessions (hash TEXT PRIMARY KEY, name TEXT, sso INTEGER, expires INTEGER);
  CREATE TABLE IF NOT EXISTS server_keys (public TEXT PRIMARY KEY, hash BLOB, label TEXT, at INTEGER, server TEXT);
  CREATE TABLE IF NOT EXISTS api_tokens (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT, role TEXT, hash TEXT UNIQUE, at INTEGER);
  CREATE TABLE IF NOT EXISTS dashboards (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT, charts TEXT);
`
export const TABLES = [...CREATE.matchAll(/CREATE TABLE IF NOT EXISTS (\w+)/g)].map(m => m[1])

const CHANNEL = [['email', "TEXT DEFAULT ''"], ['headers', "TEXT DEFAULT '{}'"], ['pagerduty', "TEXT DEFAULT ''"], ['paused', 'REAL DEFAULT 0']]
/** Columns added after the first version of a table. */
const ADDED: Record<string, string[][]> = {
  alert_rules: [
    ...CHANNEL, ['metric', 'TEXT'], ['operator', "TEXT DEFAULT 'above'"], ['servers', "TEXT DEFAULT '[]'"], ['processes', "TEXT DEFAULT '[]'"],
    ['action', "TEXT DEFAULT ''"], ['hold', 'REAL DEFAULT 0'],
  ],
  uptime_checks: [...CHANNEL, ['status', 'REAL DEFAULT 0'], ['retries', 'REAL DEFAULT 0'], ['maxLatency', 'REAL DEFAULT 0'], ['sslDays', 'REAL DEFAULT 0'], ['body', "TEXT DEFAULT ''"], ['isPublic', 'REAL DEFAULT 0']],
}

/** Creates what is missing, also in a database from an older version. */
export async function migrate(driver: Driver) {
  await driver.create(CREATE)
  for (const [table, columns] of Object.entries(ADDED)) for (const [name, type] of columns) await driver.addColumn(table, name, type)
}
