'use client';

import { useCallback, useState } from 'react';
import { Select } from '@/components/chrome/Select';
import { AuditRecords } from '@/components/identity/AuditRecords';
import { identityApi } from '@/lib/api/identity';
import { auditByline } from '@/lib/group-page';
import {
  AUDIT_PERIODS,
  PERSON_ACCESS_ACTIONS,
  auditSince,
  personAuditSubject,
  personAuditTitle,
} from '@/lib/person-audit';

const PAGE = 25;

/**
 * Yetki geçmişi on the person card: the roles, assignments, memberships and leaderships the
 * person got or lost, who made each change and from where. Only for core's `audit.read`.
 */
export function PersonAccessHistory({
  userId,
  version,
}: {
  userId: string;
  /** Changes when the card was read again, after a change made on it: the history is too. */
  version: number;
}) {
  const [period, setPeriod] = useState('');
  const read = useCallback(
    (cursor?: string) =>
      identityApi.personAudit(userId, {
        actions: PERSON_ACCESS_ACTIONS,
        limit: PAGE,
        from: auditSince(period, new Date()),
        cursor,
      }),
    [userId, period],
  );
  return (
    <AuditRecords
      read={read}
      version={version}
      title={personAuditTitle}
      subject={personAuditSubject}
      detail={auditByline}
      frame={(list) => (
        <section aria-labelledby="yetki-gecmisi" className="flex min-w-0 flex-col gap-3">
          <div className="flex items-center justify-between gap-3">
            <h2 id="yetki-gecmisi" className="text-foreground text-sm font-semibold">
              Yetki geçmişi
            </h2>
            <Select
              aria-label="Süre"
              className="w-40"
              value={period}
              onChange={(event) => setPeriod(event.target.value)}
            >
              {AUDIT_PERIODS.map((row) => (
                <option key={row.value} value={row.value}>
                  {row.label}
                </option>
              ))}
            </Select>
          </div>
          {list}
        </section>
      )}
    />
  );
}
