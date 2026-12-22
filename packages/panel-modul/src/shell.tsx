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
}>;

const NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Set by the panel or its server; a module's own value never goes out. */
const NOT_THE_MODULES = ['authorization', 'cookie', 'x-admin-request'];

/**
 * The context the panel gives a module, with the address checks in it. Keep it in a `useMemo`: its
 * functions are new on every call. For a theme change spread it (`{ ...ctx, theme }`), which keeps
 * them.
 */
export function createPanelContext(options: PanelContextOptions): PanelContext {
  const { prefix, product, user, theme, navigate, send, reportError } = options;
  if (!prefix.startsWith('/') || !NAME.test(prefix.slice(1))) {
    throw new Error(`panel module prefix must be one segment like /notify: ${prefix}`);
  }
  if (!NAME.test(product)) throw new Error(`panel module product is not a name: ${product}`);
  const api = `/api/bff/${product}`;

  return {
    user,
    theme,
    reportError,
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
  };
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

/**
 * A module's menu for the panel to draw: `loading` until its links are known, `failed` when they
 * could not be read (reported), and `retry` to ask again. A link to an address outside the module is
 * left out and reported. A theme change does not ask again.
 */
export function useModuleMenu(
  menu: PanelModuleMenu,
  ctx: PanelContext,
): ModuleMenuState & { retry(): void } {
  const [attempt, setAttempt] = useState(0);
  const latest = useRef(ctx);
  useEffect(() => {
    latest.current = ctx;
  }, [ctx]);

  // The answer belongs to one asking: another menu, person or attempt starts at `loading`
  const { bff } = ctx;
  const asking = useMemo(() => ({ menu, bff, attempt }), [menu, bff, attempt]);
  const [answer, setAnswer] = useState<{ asking: object; state: ModuleMenuState } | null>(null);

  useEffect(() => {
    let current = true;
    const { reportError, href } = latest.current;
    const info = { menu: asking.menu.section.id };
    (async () => asking.menu.links(latest.current))().then(
      (links) => {
        if (!current) return;
        const own = links.filter((link) => {
          try {
            href(link.path);
            return true;
          } catch (error) {
            reportError(error, info);
            return false;
          }
        });
        setAnswer({ asking, state: { status: 'ready', links: own } });
      },
      (error: unknown) => {
        if (!current) return;
        reportError(error, info);
        setAnswer({ asking, state: { status: 'failed' } });
      },
    );
    return () => {
      current = false;
    };
  }, [asking]);

  const retry = useCallback(() => setAttempt((count) => count + 1), []);
  return { ...(answer?.asking === asking ? answer.state : LOADING), retry };
}

/** Goes around the module's `./app`: the module's hooks and Link read from it. */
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
  return <PanelModuleContext.Provider value={value}>{children}</PanelModuleContext.Provider>;
}
