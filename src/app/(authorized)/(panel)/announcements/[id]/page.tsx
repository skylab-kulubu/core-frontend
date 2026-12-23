'use client';

import { useParams } from 'next/navigation';
import { NewsEditorPage } from '@/components/news/NewsEditorPage';

/** A duyuru in core; an old address naming it by its slug opens it too. */
export default function AnnouncementPage() {
  const { id } = useParams<{ id: string }>();
  return <NewsEditorPage kind="duyuru" id={decodeURIComponent(id)} />;
}
