import {createBrowserRouter, Navigate, Outlet} from 'react-router';
import {NuqsAdapter} from 'nuqs/adapters/react-router/v8';
import {LinkProvider} from '@astryxdesign/core/Link';
import AppLink from '@/components/atoms/AppLink.tsx';
import AppLayout from '@/components/templates/AppLayout.tsx';
import {useIsAdmin} from '@/api/queries.ts';

function Root() {
  return (
    <NuqsAdapter>
      <LinkProvider component={AppLink}>
        <Outlet />
      </LinkProvider>
    </NuqsAdapter>
  );
}

/** The server refuses viewers anyway; this keeps them off pages that would only show errors. */
function AdminOnly() {
  return useIsAdmin() ? <Outlet /> : <Navigate to="/" replace />;
}

// Each page is its own download, fetched when it is first opened.
export const router = createBrowserRouter([
  {element: <Root />, HydrateFallback: () => null, children: [
    {path: '/login', lazy: {Component: async () => (await import('@/pages/Login.tsx')).default}},
    {path: '/status', lazy: {Component: async () => (await import('@/pages/Status.tsx')).default}},
    {element: <AppLayout />, children: [
      {path: '/', lazy: {Component: async () => (await import('@/pages/Overview.tsx')).default}},
      {path: '/apps', lazy: {Component: async () => (await import('@/pages/Apps.tsx')).default}},
      {path: '/apps/:name', lazy: {Component: async () => (await import('@/pages/AppDetail.tsx')).default}},
      {path: '/process/:server/:id', lazy: {Component: async () => (await import('@/pages/ProcessDetail.tsx')).default}},
      {path: '/dashboards/:id?', lazy: {Component: async () => (await import('@/pages/Dashboards.tsx')).default}},
      {path: '/logs', lazy: {Component: async () => (await import('@/pages/Logs.tsx')).default}},
      {path: '/metrics', lazy: {Component: async () => (await import('@/pages/Metrics.tsx')).default}},
      {path: '/map', lazy: {Component: async () => (await import('@/pages/ServiceMap.tsx')).default}},
      {path: '/requests', lazy: {Component: async () => (await import('@/pages/Requests.tsx')).default}},
      {path: '/requests/:id', lazy: {Component: async () => (await import('@/pages/RequestDetail.tsx')).default}},
      {path: '/errors', lazy: {Component: async () => (await import('@/pages/Errors.tsx')).default}},
      {path: '/alerts', lazy: {Component: async () => (await import('@/pages/Alerts.tsx')).default}},
      {element: <AdminOnly />, children: [
        {path: '/profiles/:id', lazy: {Component: async () => (await import('@/pages/ProfileDetail.tsx')).default}},
        {path: '/servers', lazy: {Component: async () => (await import('@/pages/Servers.tsx')).default}},
        {path: '/users', lazy: {Component: async () => (await import('@/pages/Users.tsx')).default}},
        {path: '/tokens', lazy: {Component: async () => (await import('@/pages/Tokens.tsx')).default}},
      ]},
      {path: '*', element: <Navigate to="/" replace />},
    ]},
  ]},
]);
