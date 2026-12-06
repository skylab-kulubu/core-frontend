'use client';

import { NewsList } from '@/components/news/NewsList';

/** Haberler ve duyurular → Haberler: core's haber records. */
export default function NewsPage() {
  return <NewsList kind="haber" />;
}
