'use client';

import type { PanelContext, PanelModuleApp, PanelModuleMenu } from '@skylab-kulubu/panel-modul';
import {
  moduleLocation,
  PanelModuleProvider,
  useModuleMenu,
  withTheme,
} from '@skylab-kulubu/panel-modul/shell';
import { SidebarItem, SidebarSection } from '@skylab-kulubu/skylcn-ui';
import { notFound, usePathname, useSearchParams } from 'next/navigation';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { PageSkeleton } from '@/components/chrome/PageSkeleton';
import { noteModuleClosing } from '@/lib/modules/closing';
import type { ModuleHost } from '@/lib/modules/host';
import { menuIcon } from '@/lib/modules/icons';
import type { PanelModule } from '@/lib/modules/registry';
import {
  contextOf,
  loadPart,
  retryHere,
  runningBuild,
  type ModuleExports,
} from '@/lib/modules/runtime';
import { switchModuleStyles } from '@/lib/modules/styles';
import { isNavActive } from '@/lib/navigation/nav-active';
import { ModuleBoundary } from './ModuleBoundary';
import { ModuleMenuFailed, ModuleMenuLoading, ModulePageFailed } from './ModuleStates';
import type { FocusAfterRetry } from './use-focus-after-retry';

/** What draws a module once it is there; a chunk of its own (lib/modules/parts.ts). */

type Props = {
  module: PanelModule;
  host: ModuleHost;
  /** Of the place the part is drawn in; a retry may end in another card than it began on. */
  focus: FocusAfterRetry;
};

function subscribeToTheme(onChange: () => void) {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributeFilter: ['data-theme'] });
  return () => observer.disconnect();
}

/** The theme on screen, "system" already resolved (skylcn-ui writes it on <html>). */
const shownTheme = () => (document.documentElement.dataset.theme === 'light' ? 'light' : 'dark');

function useModuleContext(module: PanelModule, prefix: string, host: ModuleHost): PanelContext {
  const theme = useSyncExternalStore(subscribeToTheme, shownTheme, () => 'dark' as const);
  return useMemo(
    () => withTheme(contextOf(module, prefix, host), theme),
    [module, prefix, host, theme],
  );
}

type Loaded<K extends keyof ModuleExports> =
  | { status: 'loading' }
  | { status: 'failed' }
  | { status: 'ready'; value: ModuleExports[K] };

function usePart<K extends keyof ModuleExports>(module: PanelModule, part: K, host: ModuleHost) {
  const [state, setState] = useState<Loaded<K>>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let current = true;
    loadPart(module, part).then(
      (value) => current && setState({ status: 'ready', value }),
      () => current && setState({ status: 'failed' }),
    );
    return () => {
      current = false;
    };
  }, [module, part, attempt]);

  const retry = useCallback(async () => {
    setState({ status: 'loading' });
    if (await retryHere(module, host.user.id)) setAttempt((count) => count + 1);
  }, [module, host]);

  return { ...state, retry };
}

/** The module's section of the sidebar. */
export function ModuleMenu({ module, host, focus }: Props) {
  const menu = usePart(module, 'menu', host);
  if (menu.status === 'loading') return <ModuleMenuLoading name={module.name} />;
  // A record without a prefix is refused, so its status is `failed` too
  if (menu.status === 'failed' || module.prefix === null) {
    return (
      <ModuleMenuFailed
        id={module.id}
        name={module.name}
        onRetry={() => focus.ask(menu.retry)}
        onShown={focus.arrived}
      />
    );
  }
  return (
    <ModuleLinks
      module={module}
      prefix={module.prefix}
      host={host}
      menu={menu.value}
      focus={focus}
    />
  );
}

function ModuleLinks({
  module,
  prefix,
  host,
  menu,
  focus,
}: Props & { prefix: string; menu: PanelModuleMenu }) {
  const ctx = useModuleContext(module, prefix, host);
  const { retry, ...state } = useModuleMenu(menu, ctx);
  const pathname = usePathname();
  const search = useSearchParams().toString();
  const { label } = menu.section;
  const ready = state.status === 'ready';
  const { ask, arrived, place } = focus;
  useEffect(() => {
    if (ready) arrived(place.current?.querySelector<HTMLElement>('a[href]'));
  }, [ready, arrived, place]);

  if (state.status === 'loading') return <ModuleMenuLoading name={label} />;
  if (state.status === 'failed') {
    return (
      <ModuleMenuFailed id={module.id} name={label} onRetry={() => ask(retry)} onShown={arrived} />
    );
  }
  if (!state.links.length) return null;

  const links = state.links.map((link) => ({ ...link, href: ctx.href(link.path) }));
  // The closest one above the open page: the root is above every page of the module
  const open = links
    .map(({ href }) => href)
    .filter((href) => isNavActive(pathname, search, href))
    .reduce((longest, href) => (href.length > longest.length ? href : longest), '');
  const groups = [...new Set(links.map((link) => link.group))];
  const drawn = (group: string | undefined) =>
    links
      .filter((link) => link.group === group)
      .map(({ href, label: name, icon, badge }) => (
        <SidebarItem
          key={href}
          href={href}
          label={name}
          icon={menuIcon(icon)}
          badge={badge}
          active={href === open}
        />
      ));

  return (
    <SidebarSection label={label}>
      {groups.map((group) =>
        group ? <Group key={group} label={group} rows={drawn(group)} /> : drawn(group),
      )}
    </SidebarSection>
  );
}

function Group({ label, rows }: { label: string; rows: ReactNode }) {
  return (
    <div role="group" aria-label={label} className="flex flex-col gap-1">
      <span
        aria-hidden
        className="text-muted-foreground truncate px-2.5 pt-2 text-xs transition-opacity group-data-collapsed/sidebar:opacity-0"
      >
        {label}
      </span>
      {rows}
    </div>
  );
}

/** The module's page: whatever its `./app` draws for the open address. */
export function ModulePage({ module, prefix, host, focus }: Props & { prefix: string }) {
  const app = usePart(module, 'app', host);
  const ctx = useModuleContext(module, prefix, host);
  const { ask, arrived } = focus;
  const pathname = usePathname();
  const search = useSearchParams().toString();
  const location = useMemo(
    () => moduleLocation(prefix, pathname, search),
    [prefix, pathname, search],
  );
  // An address no module helper writes (an encoded slash)
  if (!location) notFound();

  if (app.status === 'loading') return <PageSkeleton />;
  if (app.status === 'failed') {
    return (
      <ModulePageFailed
        id={module.id}
        name={module.name}
        onRetry={() => ask(app.retry)}
        onShown={arrived}
      />
    );
  }
  return (
    <ModuleBoundary
      module={runningBuild(module)}
      resetKey={pathname}
      fallback={(reset) => (
        <ModulePageFailed
          id={module.id}
          name={module.name}
          onRetry={() =>
            ask(async () => {
              if (await retryHere(module, host.user.id)) reset();
            })
          }
          onShown={arrived}
        />
      )}
    >
      <ModuleStage id={module.id}>
        <PanelModuleProvider ctx={ctx} location={location}>
          <Drawn app={app.value} path={location.path} ctx={ctx} onShown={arrived} />
        </PanelModuleProvider>
      </ModuleStage>
    </ModuleBoundary>
  );
}

function Drawn({
  app: App,
  path,
  ctx,
  onShown,
}: {
  app: PanelModuleApp;
  path: string[];
  ctx: PanelContext;
  onShown: () => void;
}) {
  useEffect(onShown, [onShown]);
  return <App path={path} ctx={ctx} />;
}

/**
 * Around the module's page: its styles are on while it is drawn (not under the card of one that
 * broke), and its end is announced.
 */
function ModuleStage({ id, children }: { id: string; children: ReactNode }) {
  useLayoutEffect(() => {
    switchModuleStyles(id, true);
    return () => {
      switchModuleStyles(id, false);
      noteModuleClosing();
    };
  }, [id]);
  // Effects of the two kinds end in two tasks; a cleanup that throws is in either
  useEffect(() => noteModuleClosing, []);
  return children;
}
