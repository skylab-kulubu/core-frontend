'use client';

import { useCallback, useRef } from 'react';

/**
 * Pressing "Yeniden dene" takes the button away. What is drawn next says so (`arrived`), and the
 * keyboard goes on from there instead of the top of the page: from `next` (a new card's button, a
 * menu's first link), else from `place`, which holds them all.
 */
export function useFocusAfterRetry() {
  const place = useRef<HTMLDivElement>(null);
  const asked = useRef(false);
  const ask = useCallback((retry: () => void | Promise<unknown>) => {
    asked.current = true;
    return retry();
  }, []);
  const arrived = useCallback((next?: HTMLElement | null) => {
    if (!asked.current) return;
    asked.current = false;
    if (document.activeElement && document.activeElement !== document.body) return;
    (next ?? place.current)?.focus({ preventScroll: true });
  }, []);
  return { place, ask, arrived };
}

export type FocusAfterRetry = ReturnType<typeof useFocusAfterRetry>;
