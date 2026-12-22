'use client';

// The panel's side of the contract. A module imports nothing from here.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { addressUnder, pathInside } from './address.js';
import { PanelModuleContext, type ModuleLocation } from './context.js';
import {
  CONTRACT_MAJOR,
  type PanelContext,
  type PanelModuleLink,
  type PanelModuleMenu,
  type PanelModuleUser,
} from './contract.js';

export type { ModuleLocation } from './context.js';

export type PanelContextOptions = Readonly<{
  /** The module's place in the panel, one segment: `/notify`. */
  prefix: string;
  /** The product's name in the panel's server routes: `skynotify` for `/api/bff/skynotify/…`. */
  product: string;
  user: PanelModuleUser;
  theme: PanelContext['theme'];
  /** The panel's router. `href` is already checked and carries the prefix. */
  navigate(href: string, options: Readonly<{ replace: boolean; scroll: boolean }>): void;
  /**
   * The panel's own call to its server, which adds the header the server asks of every call
   * (`X-Admin-Request`) and watches the session. `url` is already checked and on the panel's
   * origin; `headers` holds the module's headers, `init` the rest.
   */
  send(url: string, init: RequestInit, headers: Record<string, string>): Promise<Response>;
  reportError: PanelContext['reportError'];
  /** Names the open page in the tab and the trail; `null` gives the section's own name back. */
  setTitle: PanelContext['setTitle'];
  /** The other products' addresses in this environment, by name: `{ forms: 'https://…' }`. */
  products: Readonly<Record<string, string | undefined>>;
}>;

const NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Set by the panel or its server; a module's own value never goes out. */
const NOT_THE_MODULES = ['authorization', 'cookie', 'x-admin-request'];

/** Who hears a context's `refreshMenu`: the useModuleMenu that draws the same module's menu. */
const menuListeners = new WeakMap<PanelContext['refreshMenu'], Set<() => void>>();

function webAddress(address: string | undefined): string | null {
  if (!address || !URL.canParse(address)) return null;
  return /^https?:$/.test(new URL(address).protocol) ? address : null;
}

/**
 * The context the panel gives a module, frozen and with the address checks in it. One per module,
 * for its menu and its pages alike, kept in a `useMemo`: its functions are new on every call. A
 * theme change goes through `withTheme`, which keeps them.
 */
export function createPanelContext(options: PanelContextOptions): PanelContext {
  const { prefix, product, user, theme, navigate, send, reportError, setTitle, products } = options;
  if (!prefix.startsWith('/') || !NAME.test(prefix.slice(1))) {
    throw new Error(`panel module prefix must be one segment like /notify: ${prefix}`);
  }
  if (!NAME.test(product)) throw new Error(`panel module product is not a name: ${product}`);
  const api = `/api/bff/${product}`;

  const listeners = new Set<() => void>();
  const refreshMenu = () => listeners.forEach((listener) => listener());
  menuListeners.set(refreshMenu, listeners);

  return Object.freeze<PanelContext>({
    user: Object.freeze({ ...user }),
    theme,
    reportError,
    refreshMenu,
    setTitle,
    productUrl: (name) => (Object.hasOwn(products, name) ? webAddress(products[name]) : null),
    href: (to) => addressUnder(prefix, to, true),
    navigate: (to, { replace = false, scroll = true } = {}) =>
      navigate(addressUnder(prefix, to, true), { replace, scroll }),
    bff: async (path, init = {}) => {
      const url = addressUnder(api, path, false);
      const { headers: given, ...rest } = init;
      const headers = new Headers(given);
      for (const name of NOT_THE_MODULES) headers.delete(name);
      // `same-origin` also stops a redirect that would lead to another host
      return send(
        url,
        { ...rest, mode: 'same-origin', credentials: 'same-origin' },
        Object.fromEntries(headers),
      );
    },
  });
}

/** The same context in another theme; its functions stay the same ones. */
export function withTheme(ctx: PanelContext, theme: PanelContext['theme']): PanelContext {
  return ctx.theme === theme ? ctx : Object.freeze({ ...ctx, theme });
}

/**
 * The open page of the module at `prefix`, from the panel's `pathname` and query string; null when
 * the address is not one of the module's (the panel's 404).
 */
export function moduleLocation(
  prefix: string,
  pathname: string,
  search: string = '',
): ModuleLocation | null {
  const inside = pathInside(prefix, pathname);
  if (inside === null) return null;
  return {
    pathname: inside,
    path: inside.split('/').filter(Boolean).map(decodeURIComponent),
    search: search && !search.startsWith('?') ? `?${search}` : search,
  };
}

/**
 * Whether the panel carries the contract major a module's registry entry names. A module it does not
 * carry is never loaded, and its place shows the card of a module that did not load. `carried` has
 * two majors only while the panel moves from one to the next.
 */
export function carriesContract(
  contract: unknown,
  carried: readonly number[] = [CONTRACT_MAJOR],
): boolean {
  return typeof contract === 'number' && carried.includes(contract);
}

export type ModuleMenuState =
  | Readonly<{ status: 'loading' }>
  | Readonly<{ status: 'ready'; links: readonly PanelModuleLink[] }>
  | Readonly<{ status: 'failed' }>;

const LOADING: ModuleMenuState = { status: 'loading' };

/** The menu's links, without those to an address outside the module (reported). Rejects if there are none to read. */
async function readLinks(menu: PanelModuleMenu, ctx: PanelContext) {
  const links: unknown = await menu.links(ctx);
  if (!Array.isArray(links)) throw new TypeError(`menu ${menu.section.id}: links is not a list`);
  return (links as PanelModuleLink[]).filter((link) => {
    try {
      ctx.href(link.path);
      return true;
    } catch (error) {
      ctx.reportError(error, { menu: menu.section.id });
      return false;
    }
  });
}

/**
 * A module's menu for the panel to draw: `loading` until its links are known, `failed` when they
 * could not be read (reported), and `retry` to ask again. The module's own `ctx.refreshMenu()` asks
 * again too; links already on screen stay until the new ones come, also when those fail. A theme
 * change does not ask again.
 */
export function useModuleMenu(
  menu: PanelModuleMenu,
  ctx: PanelContext,
): ModuleMenuState & { retry(): void } {
  const latest = useRef(ctx);
  useEffect(() => {
    latest.current = ctx;
  }, [ctx]);

  // An answer belongs to one menu and one context's functions; for others it starts at `loading`
  const { refreshMenu } = ctx;
  const source = useMemo(() => ({ menu, refreshMenu }), [menu, refreshMenu]);
  const [attempt, setAttempt] = useState(0);
  const [answer, setAnswer] = useState<{ source: object; state: ModuleMenuState } | null>(null);

  useEffect(() => {
    let current = true;
    readLinks(source.menu, latest.current).then(
      (links) => current && setAnswer({ source, state: { status: 'ready', links } }),
      (error: unknown) => {
        if (!current) return;
        latest.current.reportError(error, { menu: source.menu.section.id });
        setAnswer((held) =>
          held?.source === source && held.state.status === 'ready'
            ? held
            : { source, state: { status: 'failed' } },
        );
      },
    );
    return () => {
      current = false;
    };
  }, [source, attempt]);

  const retry = useCallback(() => {
    setAnswer((held) => (held?.state.status === 'ready' ? held : null));
    setAttempt((count) => count + 1);
  }, []);

  useEffect(() => {
    const listeners = menuListeners.get(refreshMenu);
    listeners?.add(retry);
    return () => void listeners?.delete(retry);
  }, [refreshMenu, retry]);

  return { ...(answer?.source === source ? answer.state : LOADING), retry };
}

/**
 * Goes around the module's `./app`: the module's hooks and Link read from it. When the module
 * closes, the page's name is taken back, whether or not the module did it.
 */
export function PanelModuleProvider({
  ctx,
  location,
  children,
}: {
  ctx: PanelContext;
  location: ModuleLocation;
  children: ReactNode;
}) {
  const value = useMemo(() => ({ ctx, location }), [ctx, location]);
  const { setTitle } = ctx;
  useEffect(() => () => setTitle(null), [setTitle]);
  return <PanelModuleContext.Provider value={value}>{children}</PanelModuleContext.Provider>;
}
