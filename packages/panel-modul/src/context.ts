'use client';

import { createContext, useContext, useEffect, useMemo } from 'react';
import type { PanelContext } from './contract.js';

/** The open page, from the module's root. */
export type ModuleLocation = Readonly<{
  /** `/sends/42`, percent-encoded as in the address bar. */
  pathname: string;
  /** Its segments, decoded: what the module's `./app` gets as `path`. */
  path: string[];
  /** `?tab=opens`, or empty. */
  search: string;
}>;

export type PanelModuleValue = Readonly<{ ctx: PanelContext; location: ModuleLocation }>;

export const PanelModuleContext = createContext<PanelModuleValue | null>(null);

function usePanelModule(): PanelModuleValue {
  const value = useContext(PanelModuleContext);
  if (!value) {
    throw new Error(
      'No panel around this module. Draw it in the panel or in PanelTestShell, and share @skylab-kulubu/panel-modul as one copy.',
    );
  }
  return value;
}

/** What the panel gives the module: the person, its addresses, its API and the theme. */
export function usePanelContext(): PanelContext {
  return usePanelModule().ctx;
}

/** Opens one of the module's pages: `navigate('/sends/42')`. */
export function useModuleNavigate(): PanelContext['navigate'] {
  return usePanelModule().ctx.navigate;
}

/** The open page from the module's root: `/sends/42`, never with the panel's prefix. */
export function useModulePathname(): string {
  return usePanelModule().location.pathname;
}

/** The open page's query. A copy: changing it does not change the address. */
export function useModuleSearchParams(): URLSearchParams {
  const { search } = usePanelModule().location;
  return useMemo(() => new URLSearchParams(search), [search]);
}

/** Names the open page in the browser tab and the panel's trail while the component is on screen. */
export function useModuleTitle(title: string | null | undefined): void {
  const { setTitle } = usePanelModule().ctx;
  useEffect(() => {
    if (!title) return;
    setTitle(title);
    return () => setTitle(null);
  }, [setTitle, title]);
}
