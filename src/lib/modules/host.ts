import * as Skylcn from '@skylab-kulubu/skylcn-ui';
import {
  createInstance,
  type ModuleFederation,
  type ModuleFederationRuntimePlugin,
} from '@module-federation/runtime';
import * as React from 'react';
import * as ReactDOM from 'react-dom';
import * as JsxRuntime from 'react/jsx-runtime';

/**
 * DENEME (ADR 0108, .scratch/mikro-on-yuz bilet 15): the panel loads a product's admin module at
 * runtime with Module Federation 2.0's runtime API, in the browser only. There is no Module
 * Federation build plugin in the panel (nextjs-mf has no App Router): the panel hands its own React,
 * react-dom, jsx-runtime and skylcn-ui to the module as shared singletons, and the module bundles
 * none of them (`import: false`), so there is one copy of each.
 */

export type PanelModuleEntry = Readonly<{
  /** The module's name in its build (`name` of the federation plugin). */
  name: string;
  /** Its container on the panel's own origin: /_mf/<module>/<version>/remoteEntry.js. */
  entry: string;
  /** `sha384-…` of the container, from the module's CI; the browser refuses any other bytes. */
  integrity?: string;
}>;

/** Where a module may come from: the panel's own origin, under /_mf/ (ADR 0108 karar 7). */
export const MODULE_PATH_PREFIX = '/_mf/';

export function allowedModuleUrl(url: string, origin: string): boolean {
  try {
    const parsed = new URL(url, origin);
    return parsed.origin === origin && parsed.pathname.startsWith(MODULE_PATH_PREFIX);
  } catch {
    return false;
  }
}

function originGuard(origin: string): ModuleFederationRuntimePlugin {
  return {
    name: 'panel-origin-guard',
    createScript({ url }) {
      if (!allowedModuleUrl(url, origin)) {
        throw new Error(`panel: module script outside ${MODULE_PATH_PREFIX} refused`);
      }
    },
  };
}

function integrityPlugin(
  entries: readonly PanelModuleEntry[],
  origin: string,
): ModuleFederationRuntimePlugin {
  const byUrl = new Map(
    entries
      .filter((entry) => entry.integrity)
      .map((entry) => [new URL(entry.entry, origin).href, entry.integrity!]),
  );
  return {
    name: 'panel-integrity',
    createScript({ url }) {
      const integrity = byUrl.get(new URL(url, origin).href);
      if (!integrity) return;
      const script = document.createElement('script');
      script.src = url;
      script.integrity = integrity;
      script.crossOrigin = 'anonymous';
      return { script, timeout: 15_000 };
    },
  };
}

const shared = (lib: () => unknown, version: string) => ({
  version,
  scope: 'default',
  lib,
  shareConfig: { singleton: true, requiredVersion: false as const },
});

let instance: ModuleFederation | null = null;

export function panelFederation(entries: readonly PanelModuleEntry[]): ModuleFederation {
  if (instance) return instance;
  const origin = window.location.origin;
  instance = createInstance({
    name: 'panel',
    remotes: entries.map((entry) => ({
      name: entry.name,
      entry: new URL(entry.entry, origin).href,
    })),
    shared: {
      react: shared(() => React, React.version),
      'react/jsx-runtime': shared(() => JsxRuntime, React.version),
      'react-dom': shared(() => ReactDOM, ReactDOM.version),
      '@skylab-kulubu/skylcn-ui': shared(() => Skylcn, '0.3.0'),
    },
    // The guard first: an address outside /_mf/ never becomes a script
    plugins: [originGuard(origin), integrityPlugin(entries, origin)],
  });
  return instance;
}

/** The React the panel runs, for the spike's one-copy check. */
export const panelReact = React;
