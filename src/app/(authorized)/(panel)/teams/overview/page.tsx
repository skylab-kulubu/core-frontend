'use client';

import { ClubBoard } from '@/components/club/ClubBoard';
import { PageSkeleton } from '@/components/chrome/PageSkeleton';
import { EmptyState, Forbidden } from '@/components/chrome/PageState';
import { useCapabilities } from '@/lib/capabilities-context';
import { readsClubOverview } from '@/lib/team-workspace';

/** Ekip panosu: every open Team side by side, for whom core lets read it (ADMIN, YK, DK). */
export default function ClubOverviewPage() {
  const capabilities = useCapabilities();
  if (capabilities.status === 'loading') return <PageSkeleton />;
  if (capabilities.status === 'failed') {
    return <EmptyState kind="failed" title="Ekip panosu okunamadı" />;
  }
  return readsClubOverview(capabilities) ? <ClubBoard /> : <Forbidden />;
}
