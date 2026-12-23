import {useMutation, useQueryClient} from '@tanstack/react-query';
import {client} from './client.ts';
import type {ChartSpec, Me, NewKey, Result, Settings} from './types.ts';

/** Sends a change, then refreshes the resources it touched. */
function useSend<Body, Reply = unknown>(method: 'post' | 'delete', path: string, refreshes: string[]) {
  const queries = useQueryClient();
  return useMutation({
    mutationFn: async (body: Body) => (await client.request<Reply>({method, url: path, data: body})).data,
    onSuccess: () => Promise.all(refreshes.map(resource => queries.invalidateQueries({queryKey: [resource]}))),
  });
}
type Id = {id: number};
type At = {server: string; id: number};

export function useSignIn() {
  const queries = useQueryClient();
  return useMutation({
    mutationFn: async (body: {name: string; password: string}) => (await client.post<Me>('/login', body)).data,
    onSuccess: me => queries.setQueryData(['me'], me),
  });
}
export function useSignOut() {
  const queries = useQueryClient();
  return useMutation({
    mutationFn: () => client.post('/logout', {}),
    onSuccess: () => {
      // Nothing one person loaded may be left for the next.
      queries.clear();
      queries.setQueryData(['me'], null);
    },
  });
}

export const useRemoveServer = () => useSend<{name: string; deleteHistory: boolean}>('delete', '/servers', ['servers', 'apps', 'trends', 'events', 'logs']);
export const useControl = () => useSend<At & {action: string}, Result>('post', '/control', ['servers', 'process', 'events']);
export const useRunAction = () => useSend<At & {name: string}, Result>('post', '/action', ['events']);
export const useRecordProfile = () => useSend<At & {type: string}, Result>('post', '/profile', ['events']);
export const useDeleteProfile = () => useSend<Id>('delete', '/profile', ['profiles']);
export const useSaveSettings = () => useSend<At & {settings: Partial<Settings>}, Result>('post', '/config', ['process']);

export const useSaveRule = () => useSend<object>('post', '/alerts', ['alerts']);
export const useDeleteRule = () => useSend<Id>('delete', '/alerts', ['alerts']);
export const usePauseRule = () => useSend<Id & {paused: boolean}>('post', '/alerts/pause', ['alerts']);
export const useTestRule = () => useSend<Id, Result>('post', '/alerts/test', []);
export const useSaveCheck = () => useSend<object>('post', '/checks', ['checks']);
export const useDeleteCheck = () => useSend<Id>('delete', '/checks', ['checks']);
export const usePauseCheck = () => useSend<Id & {paused: boolean}>('post', '/checks/pause', ['checks']);
export const useTestCheck = () => useSend<Id, Result>('post', '/checks/test', []);

export const useSaveDashboard = () => useSend<{id?: number; name: string; charts: ChartSpec[]}, Id>('post', '/dashboards', ['dashboards', 'dashboard']);
export const useDeleteDashboard = () => useSend<Id>('delete', '/dashboards', ['dashboards']);

export const useCreateKey = () => useSend<{label: string}, NewKey>('post', '/keys', ['keys']);
export const useRevokeKey = () => useSend<{publicKey: string}>('delete', '/keys', ['keys', 'servers']);
export const useSaveUser = () => useSend<{name: string; password: string; role: string}>('post', '/users', ['users']);
export const useDeleteUser = () => useSend<{name: string}>('delete', '/users', ['users']);
export const useCreateToken = () => useSend<{name: string; role: string}, {token: string}>('post', '/tokens', ['tokens']);
export const useRevokeToken = () => useSend<Id>('delete', '/tokens', ['tokens']);
