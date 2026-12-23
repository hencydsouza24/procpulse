import axios, {isAxiosError} from 'axios';
import {QueryClient} from '@tanstack/react-query';

/** What the server said, or that it could not be reached. */
export class ApiError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message);
  }
}

export const queryClient = new QueryClient({
  defaultOptions: {queries: {
    // A clear refusal will not change by asking again.
    retry: (count, error) => count < 2 && !(error instanceof ApiError && error.status && error.status < 500),
  }},
});

export const client = axios.create({baseURL: '/api'});
client.interceptors.response.use(undefined, error => {
  if (!isAxiosError(error) || !error.response) throw new ApiError('Cannot reach the Procpulse server. Data may be old.');
  const {status, data} = error.response;
  // The session ended: forgetting who is signed in sends the router to the login page.
  if (status === 401) queryClient.setQueryData(['me'], null);
  throw new ApiError(data?.msg ?? 'The request failed', status);
});

export const errorOf = (...sources: {error: Error | null}[]) => sources.find(s => s.error)?.error?.message;
