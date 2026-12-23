'use client';

import { useParams } from 'next/navigation';
import { useCallback, useState } from 'react';
import { Forbidden, NotFoundState } from '@/components/chrome/PageState';
import { useChromeCrumbName } from '@/components/layout/chrome-crumb-names';
import { PageHeader } from '@/components/layout/PageHeader';
import { useRead } from '@/components/scheduling/CompetitionAdjustments';
import { CompetitionBoard } from '@/components/scheduling/CompetitionBoard';
import { staffedEventLine } from '@/components/scheduling/StaffedCompetitions';
import {
  competitionsApi,
  staffedCompetitionHref,
  type StaffedCompetition,
} from '@/lib/api/competitions';

const readMine = () => competitionsApi.mineStaff();

/**
 * One Competition for its staff, who may not open its Event: the Event's name comes from their own
 * list, everything else from the Competition.
 */
export default function StaffedCompetitionPage() {
  const id = decodeURIComponent(useParams<{ competitionId: string }>().competitionId);
  const [closed, setClosed] = useState<403 | 404 | null>(null);
  const mine = useRead<StaffedCompetition[]>(readMine, true, null);
  const row = mine.found?.find((one) => one.competition.id === id);
  useChromeCrumbName(staffedCompetitionHref(id), row?.competition.name);
  const onClosed = useCallback((status: 403 | 404) => setClosed(status), []);

  if (closed === 404) return <NotFoundState />;
  if (closed === 403) {
    return <Forbidden pageTitle="Yarışma" note="Görevin bitmiş ya da geri alınmış olabilir." />;
  }
  return (
    <div className="space-y-6">
      <PageHeader title={row ? staffedEventLine(row) : 'Yarışma'} />
      <CompetitionBoard only={{ id, onClosed }} />
    </div>
  );
}
