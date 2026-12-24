import type {Process, Target, Values, Version} from '@/api/types.ts';

export const bytes = (value?: number) =>
  value === undefined ? '-'
  : value >= 1073741824 ? `${(value / 1073741824).toFixed(1)} GB`
  : value >= 1048576 || value === 0 ? `${Math.round(value / 1048576)} MB`
  : `${Math.max(1, Math.round(value / 1024))} KB`;

/** A length given in milliseconds. */
export const millis = (v: number) => (v >= 1000 ? `${(v / 1000).toFixed(v >= 10_000 ? 0 : 1)} s` : `${v >= 10 ? Math.round(v) : Math.round(v * 10) / 10} ms`);

/** Rounded down, so 100% means it never failed. */
export const percentUp = (share: number) => `${(Math.floor(share * 10000) / 100).toFixed(2)}%`;

/** The name of a part of the service map, without its kind. */
export const partName = (id: string) => id.slice(id.indexOf(' ') + 1);
/** How many of the calls failed, as a percentage. */
export const share = ({failed, count}: {failed: number; count: number}) => `${count ? Math.round((1000 * failed) / count) / 10 : 0}%`;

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
export const appHref = (name: string) => `/apps/${encodeURIComponent(name)}`;
export const when = (at: number) => new Date(at).toLocaleString([], {day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'});
/** Git branch and short commit; a star means files were changed after it. */
export const versionLabel = (v: Version) => `${v.branch} ${v.revision.slice(0, 7)}${v.hasChanges ? '*' : ''}`;
export const targetLabel = (t: Target) => `${t.name} #${t.id} (${t.server})`;
export const isOtel = (metric: string) => metric.startsWith('otel:');
/** For an OpenTelemetry metric a target is a set of labels of one app. */
export const lineLabel = (metric: string) => (isOtel(metric) ? (t: Target) => (t.name ? `${t.name} (${t.server})` : t.server) : targetLabel);
/** The top of a chart whose numbers may all be far below 1. */
export const peak = (series: {values: Values}[]) => Math.max(0, ...series.flatMap(s => s.values.map(v => v ?? 0))) || 1;

const percent = (v: number) => `${Math.round(v * 10) / 10}%`;
// Units for the metrics PM2 adds on its own; custom metrics show as plain numbers.
const UNITS: Record<string, string> = {
  'Heap Size': ' MiB', 'Used Heap Size': ' MiB', 'Heap Usage': '%', 'Event Loop Latency': ' ms', 'Event Loop Latency p95': ' ms',
  HTTP: ' req/min', 'HTTP Mean Latency': ' ms', 'HTTP P95 Latency': ' ms', HTTPS: ' req/min', 'HTTPS Mean Latency': ' ms', 'HTTPS P95 Latency': ' ms',
};
const LABELS: Record<string, string> = {cpu: 'CPU', memory: 'Memory', restarts: 'Restarts', HTTP: 'HTTP requests', HTTPS: 'HTTPS requests'};
const nameOf = (metric: string) => metric.replace(/^custom:/, '');
export const metricLabel = (metric: string) => LABELS[nameOf(metric)] ?? nameOf(metric);
const plain = (v: number) => v.toLocaleString(undefined, {maximumFractionDigits: Math.abs(v) < 1 ? 4 : 2});
/** Takes a unit the way OpenTelemetry writes it: By, s, ms, {order}. */
export function formatUnit(unit = '', isRate = false) {
  const name = unit.replace(/[{}]/g, '');
  const write = unit === 'By' ? bytes : unit === 's' ? (v: number) => millis(v * 1000) : unit === 'ms' ? millis : unit === '%' ? percent
    : (v: number) => plain(v) + (name && name !== '1' ? ` ${name}` : '');
  return isRate ? (v: number) => `${write(v)}/min` : write;
}
/** Takes cpu, memory, restarts or custom:<name>. */
export const formatMetric = (metric: string) =>
  metric === 'cpu' ? percent : metric === 'memory' ? bytes : (v: number) => `${(Math.round(v * 100) / 100).toLocaleString()}${UNITS[nameOf(metric)] ?? ''}`;
