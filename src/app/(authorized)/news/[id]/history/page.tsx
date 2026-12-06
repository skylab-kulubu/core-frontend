'use client';

import { useParams } from 'next/navigation';
import { NewsEditorPage } from '@/components/news/NewsEditorPage';

/** A haber's history: its versions, their differences and the audit record. */
export default function NewsHistoryPage() {
  const { id } = useParams<{ id: string }>();
  return <NewsEditorPage kind="haber" id={decodeURIComponent(id)} section="history" />;
}
