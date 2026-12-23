'use client';

import { useParams } from 'next/navigation';
import { NewsEditorPage } from '@/components/news/NewsEditorPage';

/** A duyuru's history: its versions, their differences and the audit record. */
export default function AnnouncementHistoryPage() {
  const { id } = useParams<{ id: string }>();
  return <NewsEditorPage kind="duyuru" id={decodeURIComponent(id)} section="history" />;
}
