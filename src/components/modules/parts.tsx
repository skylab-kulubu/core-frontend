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
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
  type RefObject,
} from 'react';
import { PageSkeleton } from '@/components/chrome/PageSkeleton';
import { noteModuleClosing } from '@/lib/modules/closing';
import type { ModuleHost } from '@/lib/modules/host';
import { menuIcon } from '@/lib/modules/icons';
import type { PanelModule } from '@/lib/modules/registry';
import { contextOf, loadPart, retryHere, type ModuleExports } from '@/lib/modules/runtime';
import { switchModuleStyles } from '@/lib/modules/styles';
import { isNavActive } from '@/lib/navigation/nav-active';
import { ModuleBoundary } from './ModuleBoundary';
import { ModuleMenuFailed, ModuleMenuLoading, ModulePageFailed } from './ModuleStates';

/** What draws a module once it is there; a chunk of its own (lib/modules/parts.ts). */

type Props = { module: PanelModule; host: ModuleHost };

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

/**
 * Pressing "Yeniden dene" takes the button away; once the module is there, the keyboard goes on
 * from its place instead of the top of the page.
 */
function useFocusAfterRetry(place: RefObject<HTMLElement | null>) {
  const asked = useRef(false);
  const ask = useCallback((retry: () => void) => {
    asked.current = true;
    retry();
  }, []);
  const arrived = useCallback(() => {
    if (!asked.current) return;
    asked.current = false;
    if (document.activeElement && document.activeElement !== document.body) return;
    const target = place.current?.querySelector<HTMLElement>('a[href]') ?? place.current;
    target?.focus({ preventScroll: true });
  }, [place]);
  return { ask, arrived };
}

/** The module's section of the sidebar. */
export function ModuleMenu({ module, host }: Props) {
  const menu = usePart(module, 'menu', host);
  const place = useRef<HTMLDivElement>(null);
  const focus = useFocusAfterRetry(place);
  if (menu.status === 'loading') return <ModuleMenuLoading name={module.name} />;
  // A record without a prefix is refused, so its status is `failed` too
  if (menu.status === 'failed' || module.prefix === null) {
    return <ModuleMenuFailed name={module.name} onRetry={() => focus.ask(menu.retry)} />;
  }
  return (
    <div ref={place}>
      <ModuleLinks
        module={module}
        prefix={module.prefix}
        host={host}
        menu={menu.value}
        focus={focus}
      />
    </div>
  );
}

function ModuleLinks({
  module,
  prefix,
  host,
  menu,
  focus,
}: Props & {
  prefix: string;
  menu: PanelModuleMenu;
  focus: ReturnType<typeof useFocusAfterRetry>;
}) {
  const ctx = useModuleContext(module, prefix, host);
  const { retry, ...state } = useModuleMenu(menu, ctx);
  const pathname = usePathname();
  const search = useSearchParams().toString();
  const { label } = menu.section;
  const ready = state.status === 'ready';
  const { arrived } = focus;
  useEffect(() => {
    if (ready) arrived();
  }, [ready, arrived]);

  if (state.status === 'loading') return <ModuleMenuLoading name={label} />;
  if (state.status === 'failed') {
    return <ModuleMenuFailed name={label} onRetry={() => focus.ask(retry)} />;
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
        className="text-muted-foreground/80 truncate px-2.5 pt-2 text-xs transition-opacity group-data-collapsed/sidebar:opacity-0"
      >
        {label}
      </span>
      {rows}
    </div>
  );
}

/** The module's page: whatever its `./app` draws for the open address. */
export function ModulePage({ module, prefix, host }: Props & { prefix: string }) {
  const app = usePart(module, 'app', host);
  const ctx = useModuleContext(module, prefix, host);
  const place = useRef<HTMLDivElement>(null);
  const { ask, arrived } = useFocusAfterRetry(place);
  const ready = app.status === 'ready';
  useEffect(() => {
    if (ready) arrived();
  }, [ready, arrived]);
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
    return <ModulePageFailed name={module.name} onRetry={() => ask(app.retry)} />;
  }
  return (
    <div ref={place} tabIndex={-1} className="outline-hidden">
      <ModuleStage id={module.id}>
        <ModuleBoundary
          module={module}
          resetKey={pathname}
          fallback={(reset) => (
            <ModulePageFailed
              name={module.name}
              onRetry={async () => {
                if (!(await retryHere(module, host.user.id))) return;
                reset();
                requestAnimationFrame(() => place.current?.focus({ preventScroll: true }));
              }}
            />
          )}
        >
          <PanelModuleProvider ctx={ctx} location={location}>
            <Drawn app={app.value} path={location.path} ctx={ctx} />
          </PanelModuleProvider>
        </ModuleBoundary>
      </ModuleStage>
    </div>
  );
}

function Drawn({
  app: App,
  path,
  ctx,
}: {
  app: PanelModuleApp;
  path: string[];
  ctx: PanelContext;
}) {
  return <App path={path} ctx={ctx} />;
}

/** Around the module's page: its styles are on while it is open, and its end is announced. */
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
