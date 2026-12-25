'use client';

import {
  AppShell,
  AppShellActions,
  Breadcrumbs,
  ControlSizeProvider,
} from '@skylab-kulubu/skylcn-ui';
import { usePathname } from 'next/navigation';
import { useEffect } from 'react';
import { NewEventProvider } from '@/components/scheduling/NewEventProvider';
import { ModuleHostProvider } from '@/components/modules/ModuleHostProvider';
import { ModuleLeftovers } from '@/components/modules/ModuleLeftovers';
import { useAuth } from '@/context/AuthContext';
import { CapabilitiesProvider } from '@/lib/capabilities-context';
import {
  chromeCrumbs,
  chromeDocumentTitle,
  documentTitle,
  type ChromeCrumb,
} from '@/lib/chrome-breadcrumbs';
import { isFocusPath } from '@/lib/event-workspace';
import { useOpenModule } from '@/lib/modules/host';
import type { UserDto } from '@/types/api';
import { AdminSearch, SearchTrigger } from './AdminSearch';
import { AdminSidebar } from './AdminSidebar';
import { ChromeCrumbNamesProvider, useChromeCrumbNames } from './chrome-crumb-names';
import { EnvironmentBadge, EnvironmentStrip } from './EnvironmentStrip';
import { UserMenu } from './UserMenu';
import { ExpiredTermsBanner } from './ExpiredTermsBanner';
import { MembershipStrip } from './MembershipStrip';
import { useMembershipReminder } from './use-membership-reminder';
import { ChromeNavigationProvider, useNavigationContext } from './use-navigation-context';

type AuthenticatedChromeProps = Readonly<{
  children: React.ReactNode;
  sidebarUser: UserDto;
}>;

/**
 * How the trail gives way when its cell is narrow. A two-step trail keeps the section whole and
 * cuts the record's name ("Yıllar > 2026-2027 …"); skylcn-ui keeps the last step whole and cuts
 * the ones before it, which left "S > 2026-2027 Güz-Bahar". Longer trails keep skylcn-ui's rule
 * down to a legible step: its steps shrink to nothing, and what no longer fitted was drawn under
 * the record's name. Past that the name is cut, and a trail of four steps or more shows only the
 * way back and the page, as on phones. The cell is the container (TopBar).
 */
export const TRAIL_GIVES_WAY = [
  '[&_ol>li:first-child:nth-last-child(2)]:shrink-0',
  '[&_ol>li:last-child:nth-child(2)]:min-w-0 [&_ol>li:last-child:nth-child(2)]:shrink',
  '[&_ol>li:first-child:nth-last-child(n+3)]:min-w-7 [&_ol>li:first-child:nth-last-child(n+3)]:shrink-20',
  '[&_ol>li:nth-child(n+2):not(:last-child)]:min-w-13 [&_ol>li:nth-child(n+2):not(:last-child)]:shrink-120',
  '[&_ol>li:last-child:nth-child(n+3)]:min-w-0 [&_ol>li:last-child:nth-child(n+3)]:shrink',
  '@max-sm:[&_ol:has(>li:nth-child(4))>li:nth-last-child(n+3)]:hidden',
  '@max-sm:[&_ol:has(>li:nth-child(4))>li:nth-last-child(2)>svg]:hidden',
].join(' ');

/** A runtime module's trail: the product, then the page's name once the module has given it. */
function useModuleCrumbs(pathname: string): ChromeCrumb[] | null {
  const open = useOpenModule(pathname);
  if (!open) return null;
  const product = { href: open.prefix, label: open.name };
  return open.title ? [product, { href: pathname, label: open.title }] : [product];
}

function ChromeTrail({ pathname }: { pathname: string }) {
  const names = useChromeCrumbNames();
  const items = useModuleCrumbs(pathname) ?? chromeCrumbs(pathname, names);
  return <Breadcrumbs className={TRAIL_GIVES_WAY} items={items} />;
}

/**
 * The top bar's row, as in the Azure portal and Entra: the trail on the left and, from lg,
 * the search box: beside the trail, and in the middle once the row is wide enough for both; the
 * trail keeps the width a long one needs there, so no step goes as the window grows. The account
 * sits after it (AppShellActions). From md to lg, with the menu beside the page, a box and a long
 * name in the account left the trail no room: the search is a magnifier. On phones the row is the
 * trail alone; the magnifier is beside the account.
 *
 * skylcn-ui's AppShell header takes one node; a centred search slot belongs there.
 */
function TopBar({ pathname }: { pathname: string }) {
  return (
    <div className="grid min-w-0 items-center gap-3 md:grid-cols-[minmax(0,1fr)_auto] lg:grid-cols-[minmax(0,1fr)_minmax(10rem,16rem)] 2xl:grid-cols-[minmax(24rem,1fr)_minmax(14rem,26rem)_minmax(0,1fr)]">
      <div className="@container min-w-0">
        <ChromeTrail pathname={pathname} />
      </div>
      <div className="hidden md:block lg:hidden">
        <SearchTrigger variant="icon" />
      </div>
      <div className="hidden lg:block">
        <SearchTrigger />
      </div>
    </div>
  );
}

/** Names the browser tab after the page, its record's name once the page has read it. */
function DocumentTitle({ pathname }: { pathname: string }) {
  const names = useChromeCrumbNames();
  const inModule = useModuleCrumbs(pathname);
  const title = inModule
    ? documentTitle(inModule.map((crumb) => crumb.label))
    : chromeDocumentTitle(pathname, names);
  useEffect(() => {
    const apply = () => {
      if (document.title !== title) document.title = title;
    };
    apply();
    // Next writes the layout's metadata title after the page mounts (streamed metadata); the
    // page's own name wins whenever it does
    const observer = new MutationObserver(apply);
    observer.observe(document.head, { childList: true, subtree: true, characterData: true });
    return () => observer.disconnect();
  }, [title]);
  return null;
}

export function AuthenticatedChrome({ children, sidebarUser }: AuthenticatedChromeProps) {
  const { user } = useAuth();
  const current = user ?? sidebarUser;
  return (
    <CapabilitiesProvider userId={current.id}>
      <ModuleHostProvider user={current}>
        <SignedInChrome current={current}>{children}</SignedInChrome>
      </ModuleHostProvider>
    </CapabilitiesProvider>
  );
}

function SignedInChrome({ children, current }: { children: React.ReactNode; current: UserDto }) {
  const pathname = usePathname() || '/dashboard';
  const navigationContext = useNavigationContext(current);
  const reminder = useMembershipReminder(pathname);
  // Inputs and selects at skylcn-ui's lg size: 14px text, the panel's body size. The pages
  // read the menu's facts the sidebar is drawn from (Özet: where the panel opens)
  const page = (
    <ChromeNavigationProvider value={navigationContext}>
      <ControlSizeProvider size="lg">
        {/* With the strip up, a page that fills the panel fills what is left under it; without
            it these two are no boxes at all. They stay, so the page is not mounted again */}
        <div
          className={
            reminder ? 'flex flex-col gap-4 md:has-data-[slot=app-shell-fill]:h-full' : 'contents'
          }
        >
          <ExpiredTermsBanner />
          <MembershipStrip reminder={reminder} pathname={pathname} />
          <div className={reminder ? 'min-w-0 md:min-h-0 md:flex-1' : 'contents'}>
            <ModuleLeftovers>{children}</ModuleLeftovers>
          </div>
        </div>
      </ControlSizeProvider>
    </ChromeNavigationProvider>
  );

  return (
    <NewEventProvider>
      <ChromeCrumbNamesProvider>
        <DocumentTitle pathname={pathname} />
        {isFocusPath(pathname) ? (
          // A task done start to finish (the door): no sidebar, the page leads back itself
          <>
            <EnvironmentStrip />
            {page}
          </>
        ) : (
          <AdminSearch user={current} navigationContext={navigationContext}>
            <EnvironmentStrip withLabel={false} />
            <AppShell
              // Keeps the collapsed choice people made before the move to skylcn-ui
              storageKey="skylab.admin.sidebar-collapsed"
              sidebar={<AdminSidebar user={current} navigationContext={navigationContext} />}
              header={<TopBar pathname={pathname} />}
            >
              <AppShellActions
                phone={
                  <>
                    <SearchTrigger variant="icon" />
                    <EnvironmentBadge />
                    <UserMenu user={current} editSites={navigationContext.editSites} />
                  </>
                }
              >
                <EnvironmentBadge />
                <UserMenu user={current} editSites={navigationContext.editSites} />
              </AppShellActions>
              {page}
            </AppShell>
          </AdminSearch>
        )}
      </ChromeCrumbNamesProvider>
    </NewEventProvider>
  );
}
