import { redirect } from 'next/navigation';
import { eventTabHref } from '@/lib/event-workspace';

// The pages of the old competitor list: the form ("new") and a record. Both are the Yarışma tab now
export default async function CompetitorRedirect({ params }: { params: Promise<{ id: string }> }) {
  redirect(eventTabHref((await params).id, 'competition'));
}
