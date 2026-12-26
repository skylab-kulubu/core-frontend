'use client';

import { useParams } from 'next/navigation';
import { NewsEditorPage } from '@/components/news/NewsEditorPage';

/** What came of a haber once it was published, in counts: its e-mail and its short link. */
export default function NewsResultsPage() {
  const { id } = useParams<{ id: string }>();
  return <NewsEditorPage kind="haber" id={decodeURIComponent(id)} section="results" />;
}
