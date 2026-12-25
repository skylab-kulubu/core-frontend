'use client';

import {
  createInstance,
  type ModuleFederation,
  type ModuleFederationRuntimePlugin,
} from '@module-federation/runtime';
import * as PanelModul from '@skylab-kulubu/panel-modul';
import type { PanelContext, PanelModuleApp, PanelModuleMenu } from '@skylab-kulubu/panel-modul';
import { carriesContract, createPanelContext } from '@skylab-kulubu/panel-modul/shell';
import * as React from 'react';
import * as ReactDOM from 'react-dom';
import * as JsxRuntime from 'react/jsx-runtime';
import { bffFetch } from '@/lib/api/core';
import { forgetShellApps, readShellApps } from '@/lib/use-shell-apps';
import { version as contractVersion } from '../../../packages/panel-modul/package.json';
import type { ModuleHost } from './host';
import { DEV_VERSION, moduleEntry, moduleProduct, type PanelModule } from './registry';
import { reportModuleError, reportModuleLoad } from './report';
import { watchModuleStyles } from './styles';

/**
 * Loads the products' modules with Module Federation's runtime, in the browser only. The panel
 * gives each module its own copy of React, skylcn-ui and the contract package, and a module brings
 * none of them, so there is one of each on the page. Reached through a dynamic import alone
 * (parts.ts): nobody without a module downloads it.
 */

/** A module that has not come by then counts as one that did not load. */
export const LOAD_TIMEOUT_MS = 20_000;
const ENTRY_TIMEOUT_MS = 15_000;
export const MENU_TIMEOUT_MS = 15_000;

/** The digest each entry must match, by its address; written by readPart alone ('' in development). */
const allowed = new Map<string, string>();

/**
 * The only way a module's entry becomes a script: an address readPart has checked, on the panel's
 * own origin, with its digest on the tag, so the browser runs no other bytes.
 */
export const onlyPinnedEntries: ModuleFederationRuntimePlugin = {
  name: 'panel-pinned-entries',
  createScript({ url }) {
    const integrity = allowed.get(url);
    if (integrity === undefined) throw new Error(`panel module script refused: ${url}`);
    const script = document.createElement('script');
    script.src = url;
    script.crossOrigin = 'anonymous';
    if (integrity) script.integrity = integrity;
    return { script, timeout: ENTRY_TIMEOUT_MS };
  },
};

const one = { singleton: true, requiredVersion: false } as const;

/** A shared package read only when a module asks for it; the panel's own copy, whatever its version. */
const lazily = (read: () => Promise<unknown>) => ({
  version: '0.0.0',
  get: async () => {
    const lib = await read();
    return () => lib;
  },
  shareConfig: one,
});

let federation: Promise<ModuleFederation> | undefined;

/**
 * The panel's end of Module Federation, with everything it shares registered; a start that failed
 * is forgotten, so asking again starts again.
 */
export function panelFederation(): Promise<ModuleFederation> {
  return (federation ??= start().catch((error: unknown) => {
    federation = undefined;
    throw error;
  }));
}

async function start(): Promise<ModuleFederation> {
  const instance = createInstance({
    name: 'panel',
    remotes: [],
    shared: {
      react: { version: React.version, lib: () => React, shareConfig: one },
      'react/jsx-runtime': { version: React.version, lib: () => JsxRuntime, shareConfig: one },
      'react-dom': { version: ReactDOM.version, lib: () => ReactDOM, shareConfig: one },
      '@skylab-kulubu/skylcn-ui': lazily(() => import('@skylab-kulubu/skylcn-ui')),
      '@skylab-kulubu/skylcn-ui/charts': lazily(() => import('@skylab-kulubu/skylcn-ui/charts')),
      '@skylab-kulubu/skylcn-ui/data-table': lazily(
        () => import('@skylab-kulubu/skylcn-ui/data-table'),
      ),
      // Not a singleton: while the panel moves to a new major it gives both, by version
      '@skylab-kulubu/panel-modul': {
        version: contractVersion,
        lib: () => PanelModul,
        shareConfig: { singleton: false, requiredVersion: `^${contractVersion}` },
      },
    },
    plugins: [onlyPinnedEntries],
  });
  // Without it only the first version of a shared package is registered before the first module
  await Promise.all(instance.initializeSharing('default', { strategy: 'loaded-first' }));
  watchModuleStyles();
  return instance;
}

function within<T>(work: T | PromiseLike<T>, ms: number, what: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${what}: no answer in ${ms} ms`)), ms);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const text = (value: unknown) => (typeof value === 'string' && value ? value : undefined);

/** The links as the sidebar can draw them: anything but text in a label would break the panel. */
function readableLinks(links: unknown) {
  if (!Array.isArray(links)) throw new TypeError('the links are not a list');
  return links.map((link: unknown) => {
    const { path, label, icon, badge, group } = isRecord(link) ? link : {};
    const name = text(label);
    if (typeof path !== 'string' || !name) throw new TypeError('a link has no path or no label');
    return {
      path,
      label: name,
      icon: text(icon),
      badge: typeof badge === 'number' && Number.isFinite(badge) ? badge : undefined,
      group: text(group),
    };
  });
}

/** `./menu`'s export, checked, with a limit on how long its links may take. */
function asMenu(value: unknown): PanelModuleMenu {
  const section = isRecord(value) && isRecord(value.section) ? value.section : {};
  const id = text(section.id);
  const label = text(section.label);
  if (!id || !label) throw new TypeError('./menu has no section name');
  const menu = value as PanelModuleMenu;
  if (typeof menu.links !== 'function') throw new TypeError('./menu has no links');
  return {
    section: { id, label },
    links: async (ctx) => readableLinks(await within(menu.links(ctx), MENU_TIMEOUT_MS, 'links')),
  };
}

/** `./app`'s export: a component, also a `memo` or `lazy` one. */
function asApp(value: unknown): PanelModuleApp {
  if (typeof value === 'function' || (isRecord(value) && '$$typeof' in value)) {
    return value as unknown as PanelModuleApp;
  }
  throw new TypeError('./app is not a component');
}

/** What a module's build exposes. */
export type ModuleExports = { menu: PanelModuleMenu; app: PanelModuleApp };

async function readPart(module: PanelModule, part: keyof ModuleExports) {
  if (module.refused) throw new Error(`refused: ${module.refused}`);
  if (!carriesContract(module.contract)) throw new Error(`refused: contract ${module.contract}`);
  // The record was checked as it was read; the address is written here again, not taken from it
  const { origin } = window.location;
  const url = new URL(moduleEntry(module.id, module.version), origin).href;
  if (!module.integrity && module.version !== DEV_VERSION) throw new Error('refused: integrity');

  const instance = await panelFederation();
  const name = moduleProduct(module.id);
  if (!allowed.has(url)) {
    allowed.set(url, module.integrity);
    instance.registerRemotes([{ name, entry: url, type: 'global' }]);
  }
  const exported = await instance.loadRemote<{ default?: unknown }>(`${name}/${part}`);
  return part === 'menu' ? asMenu(exported?.default) : asApp(exported?.default);
}

const loads = new Map<string, Promise<ModuleExports[keyof ModuleExports]>>();

/**
 * One of a module's two parts, loaded once a page; a load that failed is forgotten, so asking again
 * tries again. The first build of a module that is asked for stays: Module Federation knows a
 * module by one name on a page, and the person's work goes on in the build it began in.
 */
export function loadPart<K extends keyof ModuleExports>(
  module: PanelModule,
  part: K,
): Promise<ModuleExports[K]> {
  const key = `${module.id}/${part}`;
  let load = loads.get(key);
  if (!load) {
    const build = firstBuild(module);
    const start = performance.now();
    load = within(readPart(build, part), LOAD_TIMEOUT_MS, `./${part}`);
    loads.set(key, load);
    load.then(
      () => reportModuleLoad(build, part, performance.now() - start),
      (error: unknown) => {
        loads.delete(key);
        reportModuleError(build, error, { stage: `./${part}` }, performance.now() - start);
      },
    );
  }
  return load as Promise<ModuleExports[K]>;
}

const builds = new Map<string, PanelModule>();

/** The build of a module this page runs, whatever core names by now. */
export const runningBuild = (module: PanelModule): PanelModule => builds.get(module.id) ?? module;

function firstBuild(module: PanelModule): PanelModule {
  const held = builds.get(module.id);
  if (held) return held;
  // A refused record is not a build: the next one may be right
  if (!module.refused) builds.set(module.id, module);
  return module;
}

/**
 * Asked before a module that failed is tried again: whether to try on this page. When core names
 * another build by now, the page is loaded afresh instead. Not when it names none: the page may
 * hold a form that is not saved, and loading it afresh would bring no module either.
 */
export async function retryHere(module: PanelModule, userId: string): Promise<boolean> {
  forgetShellApps();
  const answer = await readShellApps(userId);
  const now = answer?.apps.find((app) => app.id === module.id)?.module;
  const held = runningBuild(module);
  if (!now || JSON.stringify(now) === JSON.stringify(held)) return true;
  window.location.reload();
  return false;
}

const contexts = new WeakMap<ModuleHost, Map<string, PanelContext>>();

/** A module's one context for a person: its menu and its pages must share it (`refreshMenu`). */
export function contextOf(module: PanelModule, prefix: string, host: ModuleHost): PanelContext {
  let ofHost = contexts.get(host);
  if (!ofHost) contexts.set(host, (ofHost = new Map()));
  let ctx = ofHost.get(module.id);
  if (!ctx) {
    ctx = createPanelContext({
      prefix,
      product: moduleProduct(module.id),
      user: host.user,
      theme: 'dark',
      navigate: host.navigate,
      send: bffFetch,
      reportError: (error, info) => reportModuleError(module, error, info),
      setTitle: (title) => host.setTitle(prefix, text(title) ?? null),
      products: host.products,
    });
    ofHost.set(module.id, ctx);
  }
  return ctx;
}
