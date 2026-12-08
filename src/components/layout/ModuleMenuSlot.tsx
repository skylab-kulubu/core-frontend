'use client';

import { Component, type ComponentType, type ReactNode, useEffect, useState } from 'react';
import type { PanelModuleEntry } from '@/lib/modules/host';

/**
 * DENEME (ADR 0108, .scratch/mikro-on-yuz bilet 15): a product's section of the sidebar, loaded at
 * runtime from the product's own build. Only in the browser (no server render of a module); while
 * it loads the slot is empty, and if it fails the rest of the sidebar keeps working.
 */

type Loaded = {
  Menu: ComponentType;
  /** Whether the module's `react` is the panel's own (same hook functions). */
  oneReact: boolean;
  version: string;
};

class ModuleBoundary extends Component<{ name: string; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown) {
    console.error(`panel: module ${this.props.name} failed`, error);
  }
  render() {
    if (this.state.failed) {
      return (
        <p data-testid="mf-module-failed" style={{ fontSize: 12, paddingInline: 12 }}>
          {this.props.name} yüklenemedi
        </p>
      );
    }
    return this.props.children;
  }
}

/** The spike's one module, from the dev environment (the real list comes from core, bilet 04). */
function spikeEntry(): PanelModuleEntry | null {
  const entry = process.env.NEXT_PUBLIC_DENEME_MODUL_GIRIS;
  if (!entry) return null;
  // `next dev` only: the spike's tests swap the address or the digest to see them refused
  const override = (key: string) =>
    process.env.NODE_ENV === 'development' && typeof window !== 'undefined'
      ? window.localStorage.getItem(key)
      : null;
  return {
    name: 'skynotify',
    entry: override('deneme:modul-giris') ?? entry,
    integrity:
      override('deneme:modul-ozet') ?? (process.env.NEXT_PUBLIC_DENEME_MODUL_OZET || undefined),
  };
}

export function ModuleMenuSlot() {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [entry] = useState(spikeEntry);

  useEffect(() => {
    if (!entry) return;
    let cancelled = false;
    (async () => {
      // Imported here so the runtime never runs on the server
      const { panelFederation, panelReact } = await import('@/lib/modules/host');
      const federation = panelFederation([entry]);
      const remote = await federation.loadRemote<{
        default: ComponentType;
        reactOfModule: { useState: unknown; version: string };
      }>(`${entry.name}/menu`);
      if (!remote) throw new Error('empty module');
      if (cancelled) return;
      setLoaded({
        Menu: remote.default,
        oneReact: remote.reactOfModule.useState === panelReact.useState,
        version: remote.reactOfModule.version,
      });
    })().catch((reason: unknown) => {
      console.error('panel: module skynotify could not load', reason);
      if (!cancelled) setError(reason instanceof Error ? reason.message : String(reason));
    });
    return () => {
      cancelled = true;
    };
  }, [entry]);

  if (!entry) return null;
  if (error) {
    return (
      <p data-testid="mf-module-failed" title={error} style={{ fontSize: 12, paddingInline: 12 }}>
        Notify yüklenemedi
      </p>
    );
  }
  if (!loaded) return <div data-testid="mf-module-loading" aria-busy="true" />;
  const { Menu } = loaded;
  return (
    <div
      data-testid="mf-module-slot"
      data-react-tek-kopya={loaded.oneReact ? 'evet' : 'hayir'}
      data-react-surum={loaded.version}
    >
      <ModuleBoundary name="Notify">
        <Menu />
      </ModuleBoundary>
    </div>
  );
}
