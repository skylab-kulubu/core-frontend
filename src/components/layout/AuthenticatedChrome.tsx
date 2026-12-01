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
import { useAuth } from '@/context/AuthContext';
import { CapabilitiesProvider } from '@/lib/capabilities-context';
import { chromeCrumbs, chromeDocumentTitle } from '@/lib/chrome-breadcrumbs';
import { isFocusPath } from '@/lib/event-workspace';
import type { UserDto } from '@/types/api';
import { AdminSearch, SearchTrigger } from './AdminSearch';
import { AdminSidebar } from './AdminSidebar';
import { ChromeCrumbNamesProvider, useChromeCrumbNames } from './chrome-crumb-names';
import { EnvironmentBadge, EnvironmentStrip } from './EnvironmentStrip';
import { UserMenu } from './UserMenu';
import { ExpiredTermsBanner } from './ExpiredTermsBanner';
import { ChromeNavigationProvider, useNavigationContext } from './use-navigation-context';

type AuthenticatedChromeProps = Readonly<{
  children: React.ReactNode;
  sidebarUser: UserDto;
}>;

/**
 * How a two-step trail gives way when the row is narrow: the section stays whole and the
 * record's name is cut ("Sezonlar > 2026-2027 …"). skylcn-ui keeps the last step whole and
 * cuts the ones before it, which left "S > 2026-2027 Güz-Bahar". Longer trails keep that rule:
 * the steps between collapse first, so the record's name stays readable.
 */
export const TRAIL_GIVES_WAY =
  '[&_ol>li:first-child:nth-last-child(2)]:shrink-0 [&_ol>li:last-child:nth-child(2)]:min-w-0 [&_ol>li:last-child:nth-child(2)]:shrink';

function ChromeTrail({ pathname }: { pathname: string }) {
  return (
    <Breadcrumbs
      className={TRAIL_GIVES_WAY}
      items={chromeCrumbs(pathname, useChromeCrumbNames())}
    />
  );
}

/**
 * The top bar's row, as in the Azure portal and Entra: the trail on the left and, from md,
 * the search box in the middle. The account sits after it (AppShellActions). On phones the
 * row is the trail alone; the search is a magnifier beside the account.
 *
 * skylcn-ui's AppShell header takes one node; a centred search slot belongs there (Kaan).
 */
function TopBar({ pathname }: { pathname: string }) {
  return (
    <div className="grid min-w-0 items-center gap-3 md:grid-cols-[minmax(0,1fr)_minmax(14rem,26rem)_minmax(0,1fr)]">
      <div className="min-w-0">
        <ChromeTrail pathname={pathname} />
      </div>
      <div className="hidden md:block">
        <SearchTrigger />
      </div>
    </div>
  );
}

/** Names the browser tab after the page, its record's name once the page has read it. */
function DocumentTitle({ pathname }: { pathname: string }) {
  const title = chromeDocumentTitle(pathname, useChromeCrumbNames());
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
      <SignedInChrome current={current}>{children}</SignedInChrome>
    </CapabilitiesProvider>
  );
}

function SignedInChrome({ children, current }: { children: React.ReactNode; current: UserDto }) {
  const pathname = usePathname() || '/dashboard';
  const navigationContext = useNavigationContext(current);
  // Inputs and selects at skylcn-ui's lg size: 14px text, the panel's body size. The pages
  // read the menu's facts the sidebar is drawn from (Özet: where the panel opens)
  const page = (
    <ChromeNavigationProvider value={navigationContext}>
      <ControlSizeProvider size="lg">
        <ExpiredTermsBanner />
        {children}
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
