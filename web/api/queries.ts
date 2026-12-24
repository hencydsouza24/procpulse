import {keepPreviousData, queryOptions, useQuery, type UseQueryOptions} from '@tanstack/react-query';
import {ApiError, client} from './client.ts';
import type {Range} from '@/hooks/useRange.ts';
import type {
  App, AppDetail, Check, CheckHistory, Dashboard, DashboardData, Issue, Key, LogLine, LogQuery, MapEdge, MapNode, Me, MetricList, MonitorEvent, Operation, ProcessDetail, Profile, PublicStatus, Result, Rule, Server, Settings, Token, Release, Trace, TraceSummary, TrendData, User, Values,
} from './types.ts';

const LIVE = 2_000;
const SLOW = 30_000;
const HOUR = 60 * 60 * 1000;

type Options<T> = Omit<UseQueryOptions<T>, 'queryKey' | 'queryFn'>;
const get = async <T>(path: string, params?: object) => (await client.get<T>(path, {params})).data;
/** The first part of every key is the resource, which is what mutations refresh. */
const useGet = <T>(resource: string, path: string, params?: object, options?: Options<T>) =>
  useQuery<T>({queryKey: params ? [resource, params] : [resource], queryFn: () => get<T>(path, params), refetchInterval: LIVE, ...options});

/** null means signed out. */
export const meQuery = queryOptions<Me | null>({
  queryKey: ['me'],
  queryFn: () => get<Me>('/me').catch(error => {
    if (error instanceof ApiError && error.status === 401) return null;
    throw error;
  }),
  staleTime: Infinity,
});
export const useMe = () => useQuery(meQuery);
export const useIsAdmin = () => useMe().data?.role === 'admin';
export const useSignInMethods = () => useGet<{sso: boolean; password: boolean}>('auth', '/auth', undefined, {refetchInterval: false});
export const useVersion = () => useGet<Release>('version', '/version', undefined, {refetchInterval: HOUR});

export const useServers = () => useGet<Server[]>('servers', '/servers');
export const useProcess = (server: string, id: number, range: Range) =>
  useGet<ProcessDetail>('process', '/process', {server, id, ...range}, {placeholderData: keepPreviousData});
export const useApps = () => useGet<App[]>('apps', '/apps');
export const useApp = (name: string, range: Range, instances: string[]) =>
  useGet<AppDetail>('app', '/app', {name, ...range, ...(instances.length && {instances: instances.join()})}, {refetchInterval: SLOW, placeholderData: keepPreviousData});
export const useSettings = (server: string, id: number) => useQuery<Settings>({
  queryKey: ['config', {server, id}],
  queryFn: async () => {
    const reply = await get<Result<Settings>>('/config', {server, id});
    if (!reply.ok || !reply.data) throw new Error(reply.message ?? 'Could not read the settings');
    return reply.data;
  },
  // Refreshing under the form would throw away what is being typed.
  staleTime: Infinity, refetchOnMount: 'always', refetchOnWindowFocus: false, retry: false,
});
export const useTrends = (range: Range) => useGet<TrendData>('trends', '/trends', {...range}, {refetchInterval: SLOW, placeholderData: keepPreviousData});
export const useEvents = () => useGet<MonitorEvent[]>('events', '/events');
export const useLogs = (query: LogQuery) => useGet<LogLine[]>('logs', '/logs', query, {refetchInterval: query.until ? false : LIVE, placeholderData: keepPreviousData});
/** Apps that send their logs through OpenTelemetry. */
export const useLogApps = () => useGet<{id: number; name: string}[]>('log-apps', '/log-apps', undefined, {refetchInterval: SLOW});
export const useIssues = () => useGet<Issue[]>('issues', '/issues');
export const useProfiles = () => useGet<Profile[]>('profiles', '/profiles');

/** The file itself, as text. It never changes once recorded. */
export const useProfileFile = (id: number) => useQuery({
  queryKey: ['profile', id],
  queryFn: async () => (await client.get<string>('/profile', {params: {id}, responseType: 'text', transformResponse: (text, _, status) => (status === 200 ? text : JSON.parse(text))})).data,
  staleTime: Infinity,
});

export const useOperations = (range: Range, service?: string) =>
  useGet<{services: string[]; operations: Operation[]}>('operations', '/operations', {...range, service}, {refetchInterval: SLOW, placeholderData: keepPreviousData});
export const useServiceMap = (range: Range) =>
  useGet<{nodes: MapNode[]; edges: MapEdge[]}>('map', '/map', range, {refetchInterval: SLOW, placeholderData: keepPreviousData});
export const useTraces = (range: Range, filter: {service?: string; name?: string; show?: string}) =>
  useGet<TraceSummary[]>('traces', '/traces', {...range, ...filter}, {refetchInterval: SLOW, placeholderData: keepPreviousData});
/** Which of these IDs, read from log lines, are requests that were kept. */
export const useKeptTraces = (ids: string[]) => useGet<TraceSummary[]>('kept-traces', '/traces', {ids: ids.join(',')}, {enabled: ids.length > 0, refetchInterval: false, placeholderData: keepPreviousData});
export const useTrace = (id: string) => useGet<Trace>('trace', '/trace', {id}, {refetchInterval: false});

export const useRules = () => useGet<Rule[]>('alerts', '/alerts');
export const useChecks = () => useGet<Check[]>('checks', '/checks');
export const useCheckHistory = (id: number, range: Range) => useGet<CheckHistory>('check', '/check', {id, ...range}, {refetchInterval: SLOW, placeholderData: keepPreviousData});
export const usePublicStatus = () => useGet<PublicStatus>('status', '/status', undefined, {refetchInterval: SLOW});
export const useChannels = () => useGet<{email: boolean}>('channels', '/channels', undefined, {refetchInterval: false});

export const useMetrics = () => useGet<MetricList>('metrics', '/metrics', undefined, {refetchInterval: SLOW});
export const useMetric = (ids: number[], range: Range) =>
  useGet<{at: number[]; ids: number[]; values: Values[]}>('metric', '/metric', {ids: ids.join(), ...range}, {refetchInterval: SLOW, placeholderData: keepPreviousData});

export const useDashboards = () => useGet<Dashboard[]>('dashboards', '/dashboards', undefined, {refetchInterval: SLOW});
export const useDashboard = (id: number | undefined, range: Range) =>
  useGet<DashboardData>('dashboard', '/dashboard', {id, ...range}, {enabled: id !== undefined, refetchInterval: SLOW, placeholderData: keepPreviousData});

export const useKeys = () => useGet<Key[]>('keys', '/keys');
export const useUsers = () => useGet<User[]>('users', '/users', undefined, {refetchInterval: SLOW});
export const useTokens = () => useGet<Token[]>('tokens', '/tokens', undefined, {refetchInterval: SLOW});
