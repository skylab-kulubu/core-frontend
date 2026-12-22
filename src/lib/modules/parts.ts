'use client';

import { useEffect, useState } from 'react';

type Parts = typeof import('@/components/modules/parts');

let parts: Parts | undefined;
let coming: Promise<Parts> | undefined;

/**
 * What loads and draws a module: Module Federation's runtime, the contract's panel side and the
 * components. A chunk of its own, asked for the first time a module has a place on the page: the
 * people without a module (everyone, until a product has one) never download it.
 */
export function useModuleParts(): Parts | 'loading' | 'failed' {
  const [state, setState] = useState<Parts | 'loading' | 'failed'>(parts ?? 'loading');
  useEffect(() => {
    if (parts) return setState(parts);
    let current = true;
    coming ??= import('@/components/modules/parts');
    coming.then(
      (loaded) => {
        parts = loaded;
        if (current) setState(loaded);
      },
      (error: unknown) => {
        coming = undefined;
        console.error('panel module: the loader did not load', error);
        if (current) setState('failed');
      },
    );
    return () => {
      current = false;
    };
  }, []);
  return state;
}

/** After a chunk of the panel itself did not load: the page may be older than the deployed panel. */
export function reloadPage(): void {
  window.location.reload();
}
