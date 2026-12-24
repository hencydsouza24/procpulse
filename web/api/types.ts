export type Metrics = Record<string, number>;
export type Version = {branch: string; revision: string; hasChanges: boolean};
export type Process = {
  id: number; name: string; status: string; cpu: number; memory: number; restarts: number;
  startedAt: number; mode: string; script: string; interpreter: string; metrics: Metrics; actions: string[];
  environment?: string; version?: Version;
};
export type Server = {
  name: string; online: boolean; hasHelper: boolean; helperOutdated: boolean;
  host?: {cpu: number; memoryUsed: number; memoryTotal: number; diskUsed: number; diskTotal: number};
  server: {hostname?: string; platform?: string; uptime?: number; load?: number[]; totalMemory?: number; nodeVersion?: string; pm2Version?: string};
  processes: (Process & {recentCpu: number[]; recentMemory: number[]})[];
};
export type MonitorEvent = {
  at: number; server: string; process: string; processId: number; type: 'event' | 'exception' | 'action' | 'alert'; message: string; stack?: string;
};
export type Sample = {at: number; cpu: number; memory: number; restarts: number; metrics: Metrics};
export type ProcessDetail = {server: string; online: boolean; hasHelper: boolean; process: Process; history: Sample[]; events: MonitorEvent[]};
export type LogLine = {id: number; at: number; server: string; process: string; stream: string; line: string};
export type LogQuery = {server?: string; id?: number; q?: string; until?: number; limit: number};

export type Values = (number | null)[];
export type TrendData = {
  at: number[];
  processes: {server: string; id: number; name: string; cpu: Values; memory: Values; online: Values; uptime: number}[];
  hosts: {server: string; cpu: Values; memory: Values; disk: Values}[];
  exceptions: number[]; starts: number[]; out: number[]; err: number[];
};

export type App = {
  name: string; instances: {server: string; id: number; status: string}[]; errors: {hour: number; day: number; week: number};
  cpu: number; memory: number; restarts: number; requests?: number; latency?: number; eventLoop?: number; environments: string[]; versions: Version[];
};
/** metrics holds one line per shown instance, under cpu, memory, restarts or custom:<name>. */
export type AppDetail = App & {at: number[]; shown: Target[]; metrics: Record<string, Values[]>};
export type Issue = {fingerprint: string; count: number; first: number; last: number; server: string; process: string; processId: number; message: string; stack?: string};
export type Profile = {id: number; at: number; server: string; process: string; type: string; size: number};

export type SpanKind = 'request' | 'job' | 'database' | 'external' | 'other';
export type Operation = {service: string; kind: SpanKind; name: string; count: number; failed: number; total: number; mean: number; p95: number};
export type MapNode = {id: string; count: number; failed: number; p95?: number};
export type MapEdge = {from: string; to: string; count: number; failed: number; total: number; mean: number; p95: number};
export type TraceSummary = {id: string; at: number; service: string; name: string; duration: number; failed: boolean; steps: number};
export type TraceStep = {id: string; parentId: string; service: string; kind: SpanKind; name: string; start: number; duration: number; failed: boolean; status?: number};
export type Trace = TraceSummary & {spans: TraceStep[]};

type Notified = {id: number; name: string; hasWebhook: boolean; hasPagerduty: boolean; email: string; paused: boolean};
export type Rule = Notified & {
  type: string; operator: string; threshold: number; metric?: string | null; servers: string[]; processes: string[]; action: string; cooldown: number; hold: number;
};
export type Check = Notified & {
  kind: string; target: string; interval: number; timeout: number; status: number; body: string; retries: number; maxLatency: number; sslDays: number; isPublic: number;
  uptime: number | null; sslExpires?: number; last?: {at: number; ok: boolean; detail: string; latency: number};
};
/** at holds the start of each day; days says how much of it the check was up. */
export type PublicStatus = {at: number[]; checks: {name: string; state: 'up' | 'down' | 'paused' | 'waiting'; uptime: number | null; days: (number | null)[]}[]};
export type CheckHistory = {points: {at: number; latency: number; ok: number}[]};

export type Target = {server: string; id: number; name: string};
export type ChartSpec = {title: string; kind: string; metric: string; targets: Target[]};
export type Dashboard = {id: number; name: string; charts: ChartSpec[]};
/** unit and isRate come with OpenTelemetry metrics. */
export type DashboardData = {id: number; at: number[]; charts: (ChartSpec & {series: Values[]; unit?: string; isRate?: boolean})[]};
export type MetricSeries = {id: number; service: string; name: string; unit: string; kind: 'value' | 'rate'; labels: string; latest: number};
export type MetricList = {services: {name: string; isFull: boolean}[]; series: MetricSeries[]};

export type Me = {name: string; role: 'admin' | 'viewer'};
export type User = {name: string; role: string; source: 'password' | 'sso'};
export type Key = {publicKey: string; label: string; at: number; server: string | null};
export type NewKey = {publicKey: string; secretKey: string; label: string};
export type Token = {id: number; name: string; role: string; at: number};
export type Settings = {memoryMb: number; maxRestarts: number; restartDelay: number; backoff: number; killTimeout: number; cron: string; instances: number; cluster: boolean};
/** What a command sent to a server came back with. */
export type Result<T = unknown> = {ok: boolean; message?: string; data?: T};
export type Release = {current: string; latest?: string};
