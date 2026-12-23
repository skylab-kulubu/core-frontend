'use client';

import { useParams } from 'next/navigation';
import { NewsEditorPage } from '@/components/news/NewsEditorPage';

export default function NewsRecordPage() {
  const { id } = useParams<{ id: string }>();
  return <NewsEditorPage kind="haber" id={decodeURIComponent(id)} />;
}
