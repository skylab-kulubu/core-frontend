'use client';

import { AccessRequestList } from '@/components/access-requests/AccessRequestList';

/** Katılma talepleri: the waiting requests to join a Team, approved or denied here. */
export default function AccessRequestsPage() {
  return <AccessRequestList />;
}
