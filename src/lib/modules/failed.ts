'use client';

import { useEffect, useSyncExternalStore } from 'react';

/**
 * The modules with a "yüklenemedi" card on screen, in the menu or in the page's place, by app id:
 * while there is one, the switcher lists the product's own site again (AdminSidebar). The two are
 * drawn apart, so the cards say it here.
 */
const cards = new Map<string, number>();
const listeners = new Set<() => void>();
let failed: ReadonlySet<string> = new Set();

function count(id: string, by: number) {
  const left = (cards.get(id) ?? 0) + by;
  if (left > 0) cards.set(id, left);
  else cards.delete(id);
  if (failed.has(id) === cards.has(id)) return;
  failed = new Set(cards.keys());
  for (const listener of [...listeners]) listener();
}

/** For a card: the module did not load for as long as the card is drawn. */
export function useModuleFailed(id: string | undefined): void {
  useEffect(() => {
    if (!id) return;
    count(id, 1);
    return () => count(id, -1);
  }, [id]);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const none: ReadonlySet<string> = new Set();

/** The ids of the modules that did not load. */
export function useFailedModules(): ReadonlySet<string> {
  return useSyncExternalStore(
    subscribe,
    () => failed,
    () => none,
  );
}
