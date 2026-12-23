import {useEffect} from 'react';
import {Navigate, Outlet, useLocation} from 'react-router';
import {AppShell} from '@astryxdesign/core/AppShell';
import {SideNav, SideNavHeading, SideNavItem, SideNavSection} from '@astryxdesign/core/SideNav';
import {Icon} from '@astryxdesign/core/Icon';
import {Bell, Bot, Boxes, Bug, ChartLine, CodeXml, Gauge, LayoutDashboard, LogOut, Route, ScrollText, Server, Users, Waypoints} from 'lucide-react';
import ExternalLink from '@/components/atoms/ExternalLink.tsx';
import UpdateBanner from '@/components/molecules/UpdateBanner.tsx';
import ConfirmDialog from '@/components/organisms/ConfirmDialog.tsx';
import {useMe, useVersion} from '@/api/queries.ts';
import {useSignOut} from '@/api/mutations.ts';
import {pageMotion} from '@/hooks/usePageMotion.ts';
import {usePrevious} from '@/hooks/usePrevious.ts';
import {REPO} from '@/lib/repo.ts';

const MONITOR = [
  {label: 'Overview', href: '/', icon: LayoutDashboard},
  {label: 'Apps', href: '/apps', icon: Boxes},
  {label: 'Dashboards', href: '/dashboards', icon: ChartLine},
  {label: 'Logs', href: '/logs', icon: ScrollText},
  {label: 'Requests', href: '/requests', icon: Route},
  {label: 'Metrics', href: '/metrics', icon: Gauge},
  {label: 'Service map', href: '/map', icon: Waypoints},
  {label: 'Errors and profiles', href: '/errors', icon: Bug},
  {label: 'Alerts and uptime', href: '/alerts', icon: Bell},
];
const SETTINGS = [
  {label: 'Servers', href: '/servers', icon: Server},
  {label: 'Users', href: '/users', icon: Users},
  {label: 'Agent access (MCP)', href: '/tokens', icon: Bot},
];

/** Everything behind the login: menu, update notice and the current page. */
export default function AppLayout() {
  const {data: me} = useMe();
  const {data: version} = useVersion();
  const signOut = useSignOut();
  const {pathname, search} = useLocation();
  const previous = usePrevious(pathname);
  // A process page belongs to the overview it was opened from, a profile to the list it is in.
  const current = pathname.startsWith('/process/') ? '/' : pathname.startsWith('/profiles/') ? '/errors' : `/${pathname.split('/')[1]}`;
  const page = [...MONITOR, ...SETTINGS].find(p => p.href === current);
  useEffect(() => {
    document.title = page && pathname !== '/' ? `${pathname.startsWith('/process/') ? 'Process' : page.label} · Procpulse` : 'Procpulse';
  }, [page, pathname]);

  if (me === null) return <Navigate to="/login" replace state={{from: pathname + search}} />;
  const isAdmin = me?.role === 'admin';
  const items = (pages: typeof MONITOR) =>
    pages.map(p => <SideNavItem key={p.href} label={p.label} href={p.href} icon={<Icon icon={p.icon} />} isSelected={current === p.href} />);

  return (
    <AppShell
      banner={isAdmin && version?.latest && <UpdateBanner current={version.current} latest={version.latest} />}
      sideNav={
        <SideNav header={<SideNavHeading heading="Procpulse" subheading={me?.name} />} footer={
          <>
            <SideNavItem label={version ? `GitHub, v${version.current}` : 'GitHub'} href={REPO} as={ExternalLink} icon={<Icon icon={CodeXml} />} />
            <SideNavItem label="Sign out" icon={<Icon icon={LogOut} />} onClick={() => signOut.mutate()} />
          </>
        }>
          <SideNavSection title="Monitor">{items(MONITOR)}</SideNavSection>
          {isAdmin && <SideNavSection title="Settings">{items(SETTINGS)}</SideNavSection>}
        </SideNav>
      }>
      {me && <Outlet context={pageMotion(previous, pathname)} />}
      <ConfirmDialog />
    </AppShell>
  );
}
