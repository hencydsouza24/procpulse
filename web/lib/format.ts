import type {Process, Target} from '@/api/types.ts';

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
export const dateTime = (at: number) => new Date(at).toLocaleString();
/** What a date and time field shows: local time, no zone. */
export const localIso = (at: number) => new Date(at - new Date(at).getTimezoneOffset() * 60_000).toISOString().slice(0, 19);
export const processHref = (server: string, id: number) => `/process/${encodeURIComponent(server)}/${id}`;
export const targetLabel = (t: Target) => `${t.name} #${t.id} (${t.server})`;

const percent = (v: number) => `${Math.round(v * 10) / 10}%`;
const plain = (v: number) => v.toLocaleString();
export const formatMetric = (metric: string) => (metric === 'cpu' ? percent : metric === 'memory' ? bytes : plain);
