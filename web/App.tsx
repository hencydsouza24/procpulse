import {useCallback, useEffect, useState} from 'react';
import {AppShell} from '@astryxdesign/core/AppShell';
import {SideNav, SideNavHeading, SideNavItem, SideNavSection} from '@astryxdesign/core/SideNav';
import {Button} from '@astryxdesign/core/Button';
import Login from './Login.tsx';
import Overview from './Overview.tsx';
import ProcessDetail from './ProcessDetail.tsx';
import Logs from './Logs.tsx';
import Errors from './Errors.tsx';
import Keys from './Keys.tsx';
import Users from './Users.tsx';
import Tokens from './Tokens.tsx';
import Alerts from './Alerts.tsx';

function useHash() {
  const [hash, setHash] = useState(location.hash);
  useEffect(() => {
    const update = () => setHash(location.hash);
    addEventListener('hashchange', update);
    return () => removeEventListener('hashchange', update);
  }, []);
  return hash;
}

type Me = {name: string; role: 'admin' | 'viewer'};

export default function App() {
  const [isSignedOut, setSignedOut] = useState(false);
  const [me, setMe] = useState<Me>();
  const signedOut = useCallback(() => setSignedOut(true), []);
  const hash = useHash();
  const [, server, id] = /^#\/process\/([^/]+)\/(\d+)$/.exec(hash) ?? [];

  useEffect(() => {
    if (isSignedOut) return setMe(undefined);
    fetch('/api/me').then(async r => (r.ok ? setMe(await r.json()) : signedOut()));
  }, [isSignedOut, signedOut]);

  if (isSignedOut) return <Login onSignedIn={() => setSignedOut(false)} />;

  const isAdmin = me?.role === 'admin';
  const signOut = () => fetch('/api/logout', {method: 'POST'}).then(signedOut);
  const item = (label: string, href: string) => <SideNavItem label={label} href={href} isSelected={(hash || '#/') === href} />;

  return (
    <AppShell
      sideNav={
        <SideNav header={<SideNavHeading heading="Procpulse" subheading={me?.name} />} footer={<Button label="Sign out" variant="ghost" onClick={signOut} />}>
          <SideNavSection title="Monitor">
            {item('Overview', '#/')}
            {item('Logs', '#/logs')}
            {item('Errors and profiles', '#/errors')}
            {item('Alerts and uptime', '#/alerts')}
          </SideNavSection>
          {isAdmin && (
            <SideNavSection title="Settings">
              {item('Server keys', '#/keys')}
              {item('Users', '#/users')}
              {item('Agent access (MCP)', '#/tokens')}
            </SideNavSection>
          )}
        </SideNav>
      }>
      {server ? (
        <ProcessDetail server={decodeURIComponent(server)} id={Number(id)} isAdmin={isAdmin} onSignedOut={signedOut} />
      ) : hash === '#/logs' ? (
        <Logs onSignedOut={signedOut} />
      ) : hash === '#/errors' ? (
        <Errors isAdmin={isAdmin} onSignedOut={signedOut} />
      ) : hash === '#/alerts' ? (
        <Alerts isAdmin={isAdmin} onSignedOut={signedOut} />
      ) : hash === '#/tokens' && isAdmin ? (
        <Tokens onSignedOut={signedOut} />
      ) : hash === '#/keys' && isAdmin ? (
        <Keys onSignedOut={signedOut} />
      ) : hash === '#/users' && me ? (
        <Users me={me.name} onSignedOut={signedOut} />
      ) : (
        <Overview isAdmin={isAdmin} onSignedOut={signedOut} />
      )}
    </AppShell>
  );
}
