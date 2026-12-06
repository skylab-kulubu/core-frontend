'use client';

import { useEffect, useState } from 'react';
import { newsApi, type NewsSurface } from '@/lib/api/news';

let register: Promise<NewsSurface[]> | null = null;

/**
 * core's whole surface register (GET /v1/news/surfaces), read once a visit: the names of the
 * surfaces the person may not target (DK reading, a Leader on a record YK widened). A failed or
 * empty read answers none and is tried again next time; the keys stand in.
 */
export function loadSurfaceRegister(): Promise<NewsSurface[]> {
  register ??= Promise.resolve()
    .then(() => newsApi.surfaces())
    .then((list) => {
      const items = list?.items ?? [];
      if (!items.length) register = null;
      return items;
    })
    .catch(() => {
      register = null;
      return [];
    });
  return register;
}

/** The register for a component: empty until it is read. */
export function useSurfaceRegister(): NewsSurface[] {
  const [surfaces, setSurfaces] = useState<NewsSurface[]>([]);
  useEffect(() => {
    let cancelled = false;
    void loadSurfaceRegister().then((list) => {
      if (!cancelled) setSurfaces(list);
    });
    return () => {
      cancelled = true;
    };
  }, []);
  return surfaces;
}
