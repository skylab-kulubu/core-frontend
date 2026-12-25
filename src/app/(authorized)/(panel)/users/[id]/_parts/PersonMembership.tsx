'use client';

import { Button } from '@skylab-kulubu/skylcn-ui';
import { useCallback, useEffect, useRef, useState } from 'react';
import { LoadError } from '@/components/chrome/LoadError';
import { StatusChip } from '@/components/chrome/StatusChip';
import { CardSection } from '@/components/identity/UserCardView';
import { ProblemError } from '@/lib/api/core';
import { membershipsApi, type PersonMemberships } from '@/lib/api/memberships';
import {
  lira,
  membershipProblem,
  METHOD_LABELS,
  nameOr,
  STATE_CHIPS,
  yearName,
} from '@/lib/club-membership';
import type { StatusChipKind } from '@/lib/status-chip';
import { formatDay } from '@/lib/subject-requests';
import { BUTTON_TEXT, TEXT_SECONDARY } from '@/lib/ui/type-scale';
import { useAppCan } from '@/lib/use-app-can';
import type { PickedPerson } from '../../../memberships/_parts/PersonField';
import { RecordDrawer } from '../../../memberships/_parts/RecordDrawer';

type Read =
  | { status: 'loading' | 'off' }
  | { status: 'failed'; message: string }
  | { status: 'ready'; data: PersonMemberships };

type Row = { key: string; year: string; kind: StatusChipKind; label: string; detail?: string };

/** This year first when no payment on the account says it, then each payment, newest year first. */
function rowsOf({ status, year, items }: PersonMemberships): Row[] {
  const rows: Row[] = items.map((item) => {
    const chip =
      item.state === 'active' && item.year.state === 'past'
        ? { kind: 'neutral' as const, label: 'Üyeydi' }
        : STATE_CHIPS[item.state];
    return {
      key: item.id,
      year: yearName(item.year),
      kind: chip.kind,
      label: chip.label,
      detail: [
        formatDay(item.receivedOn),
        lira(item.amountKurus),
        METHOD_LABELS[item.method],
        `parayı alan: ${nameOr(item.receivedBy)}`,
      ].join(' · '),
    };
  });
  if (status === 'not_member' && year) {
    rows.unshift({ key: 'now', year: yearName(year), kind: 'pending', label: 'Üye değil' });
  }
  // Paid with their address: core puts the payment itself on the account a little later
  const onAccount = items.some((i) => i.state === 'active' && i.seasonId === year?.seasonId);
  if (status === 'member' && year && !onAccount) {
    rows.unshift({
      key: 'now',
      year: yearName(year),
      ...STATE_CHIPS.active,
      detail: 'Kayıt hesabına bağlanıyor.',
    });
  }
  return rows;
}

/** Üyelik on the person card: which years the person paid, and "Üye kaydet" for this one. */
export function PersonMembership({ person }: { person: PickedPerson }) {
  const canRecord = useAppCan(false)('membership.record');
  const [read, setRead] = useState<Read>({ status: 'loading' });
  const [round, setRound] = useState(0);
  const [recording, setRecording] = useState(false);
  const recorded = useRef(false);
  const place = useRef<HTMLDivElement>(null);
  const reload = useCallback(() => setRound((n) => n + 1), []);

  useEffect(() => {
    let live = true;
    membershipsApi
      .of(person.id)
      .then((data) => live && setRead({ status: 'ready', data }))
      .catch((error: unknown) => {
        if (!live) return;
        // No open account, or the memberships were turned off meanwhile
        if (error instanceof ProblemError && error.status === 404) setRead({ status: 'off' });
        else {
          const { message } = membershipProblem(error, 'Üyelik yüklenemedi.');
          setRead({ status: 'failed', message });
        }
      });
    return () => {
      live = false;
    };
  }, [person.id, round]);

  // "Üye kaydet" goes away with the payment, and the focus it had with it
  useEffect(() => {
    if (recorded.current && document.activeElement === document.body) place.current?.focus();
  }, [read]);

  if (read.status === 'off') return null;
  const data = read.status === 'ready' ? read.data : null;
  const rows = data ? rowsOf(data) : [];
  return (
    <div
      ref={place}
      role="group"
      aria-label="Üyelik"
      tabIndex={-1}
      className="min-w-0 self-start outline-hidden"
    >
      <CardSection
        title="Üyelik"
        actions={
          canRecord && data?.status === 'not_member' ? (
            <Button
              className={BUTTON_TEXT}
              size="xs"
              variant="outline"
              onClick={() => {
                recorded.current = false;
                setRecording(true);
              }}
            >
              Üye kaydet
            </Button>
          ) : null
        }
      >
        {read.status === 'failed' ? (
          <LoadError title={read.message} onRetry={reload} />
        ) : !data ? (
          <p className="text-subtle-foreground text-sm">Yükleniyor…</p>
        ) : (
          <>
            {data.status === 'no_year' ? (
              <p className="text-subtle-foreground text-sm">Üyelik yılı açılmadı</p>
            ) : null}
            {rows.length ? (
              <ul className="divide-border-subtle divide-y">
                {rows.map((row) => (
                  <li key={row.key} className="py-2 first:pt-0 last:pb-0">
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-foreground text-sm">{row.year}</span>
                      <StatusChip kind={row.kind} label={row.label} className="shrink-0" />
                    </div>
                    {row.detail ? (
                      <p className={`text-muted-foreground wrap-anywhere ${TEXT_SECONDARY}`}>
                        {row.detail}
                      </p>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : null}
          </>
        )}
      </CardSection>
      {canRecord ? (
        <RecordDrawer
          open={recording}
          years={data?.year ? [data.year] : []}
          person={person}
          onClose={() => setRecording(false)}
          onRecorded={() => {
            recorded.current = true;
            reload();
          }}
          focusAfter={() => (recorded.current ? place.current : null)}
        />
      ) : null}
    </div>
  );
}
