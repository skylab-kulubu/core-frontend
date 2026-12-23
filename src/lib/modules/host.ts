'use client';

import { createContext, useContext } from 'react';

/** What the panel's chrome gives the modules drawn in it; one per signed-in person, stable. */
export type ModuleHost = Readonly<{
  user: Readonly<{ id: string; name: string }>;
  navigate(href: string, options: Readonly<{ replace: boolean; scroll: boolean }>): void;
  /** Names the open page of the module at `prefix`; null takes the name back. */
  setTitle(prefix: string, title: string | null): void;
  /** Says which module's page is on screen; the function it returns takes that back. */
  open(prefix: string, name: string): () => void;
  /** The addresses of the club's products by app id, kept up to date in place. */
  products: Record<string, string>;
}>;

export const ModuleHostContext = createContext<ModuleHost | null>(null);

export function useModuleHost(): ModuleHost {
  const host = useContext(ModuleHostContext);
  if (!host) throw new Error('A module is drawn inside the panel’s chrome only');
  return host;
}

/** The module whose page is open, for the trail and the tab's title. */
export type OpenModule = Readonly<{ prefix: string; name: string; title: string | null }>;

export const OpenModuleContext = createContext<OpenModule | null>(null);

/** The open module when `pathname` is one of its pages. */
export function useOpenModule(pathname: string): OpenModule | null {
  const open = useContext(OpenModuleContext);
  return open && `${pathname}/`.startsWith(`${open.prefix}/`) ? open : null;
}
