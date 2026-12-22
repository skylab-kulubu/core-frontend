'use client';

import { NewsList } from '@/components/news/NewsList';

/** Haberler ve duyurular → Duyurular: core's duyuru records (the old address keeps working). */
export default function AnnouncementsPage() {
  return <NewsList kind="duyuru" />;
}
