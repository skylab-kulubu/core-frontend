import { redirect } from 'next/navigation';
import { eventTabHref } from '@/lib/event-workspace';

// People are added to a competition in the event's Yarışma tab; without this page the old
// address would open the record page beside it, looking for a competitor called "new"
export default async function NewCompetitorRedirect({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  redirect(eventTabHref((await params).id, 'competition'));
}
