'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ListParams } from '@/lib/ui/use-list-params';

/**
 * useListParams for a list searched by e-mail: a search with an "@" stays on the page and never
 * reaches the browser's address, where the history and the access logs would keep it.
 */
export function useAddressFreeParams([params, setParams]: [
  ListParams,
  (change: Partial<ListParams>) => void,
]): [ListParams, (change: Partial<ListParams>) => void] {
  const [q, setQ] = useState(params.q);
  const written = useRef(params.q);
  // A search changed elsewhere (a link) replaces the one kept here
  useEffect(() => {
    if (params.q === written.current) return;
    written.current = params.q;
    setQ(params.q);
  }, [params.q]);
  const set = useCallback(
    (change: Partial<ListParams>) => {
      if (change.q === undefined) {
        setParams(change);
        return;
      }
      const shown = change.q.includes('@') ? '' : change.q;
      written.current = shown;
      setQ(change.q);
      setParams({ ...change, q: shown });
    },
    [setParams],
  );
  return [useMemo(() => ({ ...params, q }), [params, q]), set];
}
