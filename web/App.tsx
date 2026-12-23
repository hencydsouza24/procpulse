import {useCallback, useEffect, useState, type ComponentProps} from 'react';
import {AppShell} from '@astryxdesign/core/AppShell';
import {SideNav, SideNavHeading, SideNavItem, SideNavSection} from '@astryxdesign/core/SideNav';
import {Icon} from '@astryxdesign/core/Icon';
import {Bell, Bot, Bug, ChartLine, CodeXml, LayoutDashboard, LogOut, ScrollText, Server as ServerIcon, Users as UsersIcon} from 'lucide-react';
import Login from './Login.tsx';
import Overview from './Overview.tsx';
import ProcessDetail from './ProcessDetail.tsx';
import Logs from './Logs.tsx';
import Errors from './Errors.tsx';
import Servers from './Servers.tsx';
import Users from './Users.tsx';
import Tokens from './Tokens.tsx';
import Alerts from './Alerts.tsx';
import Dashboards from './Dashboards.tsx';
import UpdateBanner, {REPO} from './UpdateBanner.tsx';

const ExternalLink = (props: ComponentProps<'a'>) => <a {...props} target="_blank" rel="noreferrer" />;

function useHash() {
  const [hash, setHash] = useState(location.hash);
  useEffect(() => {
    const update = () => setHash(location.hash);
    addEventListener('hashchange', update);
    return () => removeEventListener('hashchange', update);
  }, []);
  return hash;
}

const PAGES = [
  {section: 'Monitor', label: 'Overview', href: '#/', icon: LayoutDashboard},
  {section: 'Monitor', label: 'Dashboards', href: '#/dashboards', icon: ChartLine},
  {section: 'Monitor', label: 'Logs', href: '#/logs', icon: ScrollText},
  {section: 'Monitor', label: 'Errors and profiles', href: '#/errors', icon: Bug},
  {section: 'Monitor', label: 'Alerts and uptime', href: '#/alerts', icon: Bell},
  {section: 'Settings', label: 'Servers', href: '#/servers', icon: ServerIcon},
  {section: 'Settings', label: 'Users', href: '#/users', icon: UsersIcon},
  {section: 'Settings', label: 'Agent access (MCP)', href: '#/tokens', icon: Bot},
];

type Me = {name: string; role: 'admin' | 'viewer'};

export default function App() {
  const [isSignedOut, setSignedOut] = useState(false);
  const [me, setMe] = useState<Me>();
  const [version, setVersion] = useState<{current: string; latest?: string}>();
  const signedOut = useCallback(() => setSignedOut(true), []);
  const hash = useHash();
  const [, server, id] = /^#\/process\/([^/]+)\/(\d+)$/.exec(hash) ?? [];

  useEffect(() => {
    if (isSignedOut) return setMe(undefined);
    fetch('/api/me').then(async r => (r.ok ? setMe(await r.json()) : signedOut()));
    const load = () => fetch('/api/version').then(async r => r.ok && setVersion(await r.json())).catch(() => {});
    load();
    const timer = setInterval(load, 60 * 60 * 1000);
    return () => clearInterval(timer);
  }, [isSignedOut, signedOut]);

  const [isDashboards, dashboard] = /^#\/dashboards(?:\/(\d+))?$/.exec(hash) ?? [];
  // A process page belongs to the overview it was opened from.
  const current = server ? '#/' : isDashboards ? '#/dashboards' : hash || '#/';
  const page = PAGES.find(p => p.href === current);
  useEffect(() => {
    document.title = server ? 'Process · Procpulse' : page && page.href !== '#/' ? `${page.label} · Procpulse` : 'Procpulse';
  }, [page, server]);

  if (isSignedOut) return <Login onSignedIn={() => setSignedOut(false)} />;

  const isAdmin = me?.role === 'admin';
  const signOut = () => fetch('/api/logout', {method: 'POST'}).then(signedOut);
  const items = (section: string) =>
    PAGES.filter(p => p.section === section).map(p => <SideNavItem key={p.href} label={p.label} href={p.href} icon={<Icon icon={p.icon} />} isSelected={current === p.href} />);

  return (
    <AppShell
      banner={isAdmin && version?.latest && <UpdateBanner key={version.latest} current={version.current} latest={version.latest} />}
      sideNav={
        <SideNav header={<SideNavHeading heading="Procpulse" subheading={me?.name} />} footer={
          <>
            <SideNavItem label={version ? `GitHub, v${version.current}` : 'GitHub'} href={REPO} as={ExternalLink} icon={<Icon icon={CodeXml} />} />
            <SideNavItem label="Sign out" icon={<Icon icon={LogOut} />} onClick={signOut} />
          </>
        }>
          <SideNavSection title="Monitor">
            {items('Monitor')}
          </SideNavSection>
          {isAdmin && (
            <SideNavSection title="Settings">
              {items('Settings')}
            </SideNavSection>
          )}
        </SideNav>
      }>
      {server ? (
        <ProcessDetail key={`${server}/${id}`} server={decodeURIComponent(server)} id={Number(id)} isAdmin={isAdmin} onSignedOut={signedOut} />
      ) : isDashboards ? (
        <Dashboards id={dashboard ? Number(dashboard) : undefined} isAdmin={isAdmin} onSignedOut={signedOut} />
      ) : hash === '#/logs' ? (
        <Logs onSignedOut={signedOut} />
      ) : hash === '#/errors' ? (
        <Errors isAdmin={isAdmin} onSignedOut={signedOut} />
      ) : hash === '#/alerts' ? (
        <Alerts isAdmin={isAdmin} onSignedOut={signedOut} />
      ) : hash === '#/tokens' && isAdmin ? (
        <Tokens onSignedOut={signedOut} />
      ) : hash === '#/servers' && isAdmin ? (
        <Servers onSignedOut={signedOut} />
      ) : hash === '#/users' && me ? (
        <Users me={me.name} onSignedOut={signedOut} />
      ) : (
        <Overview isAdmin={isAdmin} onSignedOut={signedOut} />
      )}
    </AppShell>
  );
}
