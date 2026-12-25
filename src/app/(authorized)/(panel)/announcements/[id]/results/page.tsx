'use client';

import { useParams } from 'next/navigation';
import { NewsEditorPage } from '@/components/news/NewsEditorPage';

/** What came of a duyuru once it was published, in counts: its e-mail and its short link. */
export default function AnnouncementResultsPage() {
  const { id } = useParams<{ id: string }>();
  return <NewsEditorPage kind="duyuru" id={decodeURIComponent(id)} section="results" />;
}
