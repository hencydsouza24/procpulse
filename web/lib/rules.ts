import type {Rule} from '@/api/types.ts';

export const TYPES: Record<string, string> = {
  'process-down': 'Process not online',
  'server-offline': 'Server offline',
  'restart-loop': 'Restarts in 10 minutes',
  cpu: 'CPU',
  memory: 'Memory',
  exception: 'Exception thrown',
  metric: 'Custom metric (PM2)',
  'otel-metric': 'OpenTelemetry metric',
};
export const OPERATORS: Record<string, string> = {above: 'at or above', below: 'at or below', equal: 'equal to'};
export const ACTIONS: Record<string, string> = {restart: 'Restart the app', reload: 'Reload the app', 'cpu-profile': 'Record a CPU profile', 'heap-profile': 'Record a heap profile'};
export const UNITS: Record<string, string> = {cpu: '%', memory: ' MB'};
export const isCompared = (type: string) => ['cpu', 'memory', 'metric', 'otel-metric'].includes(type);
/** Whether the rule watches PM2 processes, which can be narrowed to a server and acted on. */
export const hasProcess = (type: string) => type !== 'server-offline' && type !== 'otel-metric';
export const needsThreshold = (type: string) => isCompared(type) || type === 'restart-loop';
export const toOptions = (labels: Record<string, string>) => Object.entries(labels).map(([value, label]) => ({value, label}));

export function describeCondition(r: Rule) {
  const words = [r.metric || TYPES[r.type]];
  if (isCompared(r.type)) words.push(OPERATORS[r.operator]);
  if (needsThreshold(r.type)) words.push(`${r.threshold}${UNITS[r.type] ?? ''}`);
  if (r.hold) words.push(`for ${r.hold}s`);
  return words.join(' ');
}
export function describeScope(r: Rule) {
  if (r.type === 'otel-metric') return r.processes.join(', ') || 'All apps';
  const where = r.servers.length ? `on ${r.servers.join(', ')}` : 'on all servers';
  return r.type === 'server-offline' ? r.servers.join(', ') || 'All servers' : `${r.processes.join(', ') || 'All apps'} ${where}`;
}
