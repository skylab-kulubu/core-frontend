'use client';

import type { ReactNode } from 'react';
import { PageSkeleton } from '@/components/chrome/PageSkeleton';
import { NotFoundState } from '@/components/chrome/PageState';
import { useCapabilities } from '@/lib/capabilities-context';
import { knowsSeries } from '@/lib/series-view';

/** The Series pages only over a core that has Series; an unreadable answer lets the page ask. */
export default function SeriesLayout({ children }: { children: ReactNode }) {
  const capabilities = useCapabilities();
  if (capabilities.status === 'loading') return <PageSkeleton variant="list" />;
  if (capabilities.status === 'ready' && !knowsSeries(capabilities)) return <NotFoundState />;
  return children;
}
