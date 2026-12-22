import { redirect } from 'next/navigation';

/** The old editor's address: the record's own page now. */
export default async function OldAnnouncementEditor({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  redirect(`/announcements/${id}`);
}
