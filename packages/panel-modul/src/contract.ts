import type { ComponentType } from 'react';

/**
 * The major version of the contract between the panel and its modules. It is the package's own
 * major version. A module is built for one of them, and the panel's module registry names it.
 */
export const CONTRACT_MAJOR = 1;

export type PanelModuleUser = Readonly<{ id: string; name: string }>;

export type NavigateOptions = Readonly<{
  /** Replaces the open address instead of adding one to the history. */
  replace?: boolean;
  /** `false` keeps the scroll position; the panel goes to the top of the page otherwise. */
  scroll?: boolean;
}>;

/**
 * What the panel gives a module. There is no token in it and no way to ask for one: the panel's
 * server puts the session's token on the calls `bff` makes.
 *
 * Every address is the module's own, written from its root (`/`, `/sends/42?tab=opens`). `navigate`
 * and `href` throw a PanelModuleAddressError for any other, and `bff` rejects with one.
 */
export type PanelContext = Readonly<{
  user: PanelModuleUser;
  /** Opens one of the module's pages. */
  navigate(to: string, options?: NavigateOptions): void;
  /** The panel's address of one of the module's pages: `/sends` gives `/notify/sends`. */
  href(to: string): string;
  /** Calls the product's own API through the panel's server: `/v1/sends`. */
  bff(path: string, init?: RequestInit): Promise<Response>;
  /** Records an error with the panel, under the module's name and version. */
  reportError(error: unknown, info?: Record<string, string>): void;
  /**
   * Asks the module's `./menu` for its links again, after something that changes them (an approval
   * given, a count gone down). The links on screen stay until the new ones are there.
   */
  refreshMenu(): void;
  /**
   * Names the open page in the browser tab and the panel's trail; `null` takes the name back. A
   * component uses `useModuleTitle`, which takes it back by itself. The panel writes the tab's title,
   * so a module's own `document.title` would not stay.
   */
  setTitle(title: string | null): void;
  /**
   * Another product's address in this environment (`productUrl('forms')`), or null when the panel
   * knows none; then draw no link. A module never writes a product's host itself.
   */
  productUrl(product: string): string | null;
  theme: 'light' | 'dark';
}>;

export type PanelModuleLink = Readonly<{
  /** The page's address from the module's root. */
  path: string;
  label: string;
  /** A lucide icon's name (`send`); the panel draws none for a name it does not know. */
  icon?: string;
  badge?: number;
  /** A heading inside the section: links of one group are drawn together, where its first stands. */
  group?: string;
}>;

/**
 * The default export of a module's `./menu`: its section of the panel's sidebar, as data. The panel
 * draws it, so it is no component.
 */
export type PanelModuleMenu = Readonly<{
  section: Readonly<{ id: string; label: string }>;
  /**
   * The pages this person may open. A promise when the product's API must be asked first
   * (`ctx.bff`): the panel draws the section's name with a placeholder until it settles. When it
   * rejects, the section shows the card of a module that did not load, whose button asks again; so
   * throw when the answer is not usable, and return an empty list only for someone with no pages.
   */
  links(ctx: PanelContext): readonly PanelModuleLink[] | Promise<readonly PanelModuleLink[]>;
}>;

/**
 * The default export of a module's `./app`: every page of the module. `path` is the address after
 * the module's root, one decoded entry per segment, empty at the root.
 */
export type PanelModuleApp = ComponentType<{ path: string[]; ctx: PanelContext }>;
