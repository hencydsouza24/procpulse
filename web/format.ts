export type Metrics = Record<string, number>;
export type Process = {
  id: number; name: string; status: string; cpu: number; memory: number; restarts: number;
  startedAt: number; mode: string; script: string; interpreter: string; metrics: Metrics; actions: string[];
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

export const bytes = (value?: number) =>
  value === undefined ? '-'
  : value >= 1073741824 ? `${(value / 1073741824).toFixed(1)} GB`
  : value >= 1048576 || value === 0 ? `${Math.round(value / 1048576)} MB`
  : `${Math.max(1, Math.round(value / 1024))} KB`;

export function duration(seconds?: number) {
  if (seconds === undefined || seconds < 0) return '-';
  if (seconds >= 86400) return `${Math.floor(seconds / 86400)}d ${Math.floor((seconds % 86400) / 3600)}h`;
  if (seconds >= 3600) return `${Math.floor(seconds / 3600)}h ${Math.floor((seconds % 3600) / 60)}m`;
  if (seconds >= 60) return `${Math.floor(seconds / 60)}m ${Math.floor(seconds % 60)}s`;
  return `${Math.floor(seconds)}s`;
}

export const uptime = (p: Process) => (p.status === 'online' ? duration((Date.now() - p.startedAt) / 1000) : '-');
export const clock = (at: number) => new Date(at).toLocaleTimeString();
export const processHref = (server: string, id: number) => `#/process/${encodeURIComponent(server)}/${id}`;
