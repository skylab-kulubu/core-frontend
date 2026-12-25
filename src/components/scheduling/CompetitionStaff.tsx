'use client';

import { cn } from '@skylab-kulubu/skylcn-ui';
import { Plus, X } from 'lucide-react';
import { useCallback, useState } from 'react';
import { ActionButton } from '@/components/chrome/ActionButton';
import { ObjectCard } from '@/components/chrome/object-page/ObjectPage';
import { PageSkeleton } from '@/components/chrome/PageSkeleton';
import { PickerDrawer } from '@/components/chrome/PickerDrawer';
import { StatusChip } from '@/components/chrome/StatusChip';
import {
  MEMBER_CANDIDATE_HINT,
  MEMBER_CANDIDATE_MIN,
  usePickerSearch,
} from '@/components/identity/use-person-search';
import { ReadFailure, useRead } from '@/components/scheduling/CompetitionAdjustments';
import { ProblemError } from '@/lib/api/core';
import {
  competitionsApi,
  type Competition,
  type CompetitionStaff as Staff,
  type StaffStatus,
} from '@/lib/api/competitions';
import { coreProblemMessage } from '@/lib/core-problems';
import { useConfirm } from '@/lib/ui/use-confirm';
import { useNotify } from '@/lib/ui/use-notify';
import { TEXT_SECONDARY } from '@/lib/ui/type-scale';

const DAY = new Intl.DateTimeFormat('tr-TR', { dateStyle: 'medium', timeZone: 'Europe/Istanbul' });

/** Why somebody on the list may not manage it now. */
const ENDED: Partial<Record<StaffStatus, string>> = {
  expired: 'Süresi doldu',
  // core does not say which: gone, or closed
  not_member: 'Açık hesabı yok',
};

/** core's own words for its directory are about Teams; here it is people who could not be read. */
function staffProblem(err: unknown, fallback: string): string {
  if (err instanceof ProblemError && err.code === 'directory_unavailable') {
    return 'Kişiler şu an okunamıyor; biraz sonra tekrar dene.';
  }
  return coreProblemMessage(err, fallback);
}

function rightLine({ expiresAt, status }: Staff): string {
  if (!expiresAt) return 'bitiş tarihi yok';
  return `${status === 'expired' ? 'bitti' : 'bitiş'} ${DAY.format(new Date(expiresAt))}`;
}

/** When the right being given ends. `dated`: whether the Event has a date, undefined when unread. */
const endsText = (dated: boolean | undefined) =>
  dated === undefined
    ? 'Yetkisi etkinlikten 30 gün sonra biter; etkinliğin tarihi yoksa sen geri alana kadar sürer.'
    : dated
      ? 'Yetkisi etkinlikten 30 gün sonra biter.'
      : 'Etkinliğin tarihi yok; yetkisi sen geri alana kadar sürer.';

/**
 * Who runs this one Competition without a right on its Event. The organizers (`can.assignStaff`)
 * add and take back; anyone else who reads the Competition reads the list, and nothing when it is
 * empty. Whose right ended, or who left the club, stays on it and is said to be so.
 */
export function CompetitionStaff({
  competition,
  eventDated,
  onChanged,
}: {
  competition: Competition;
  /** Whether its Event has a date; left out where the Event is not read. */
  eventDated?: boolean;
  /** The history beside it has a new line. */
  onChanged: () => Promise<unknown>;
}) {
  const { id, name } = competition;
  const assigns = competition.can?.assignStaff === true;
  const load = useCallback(() => competitionsApi.staff(id), [id]);
  const staff = useRead<Staff[]>(load, true, competition);
  const [confirm, dialog] = useConfirm();
  const notify = useNotify();
  const [adding, setAdding] = useState(false);

  const changed = () => Promise.all([staff.read(), onChanged()]);

  function askRevoke(row: Staff) {
    confirm({
      title: `${row.name} görevden alınsın mı?`,
      description: ENDED[row.status]
        ? 'Listeden çıkar. Yazdığı puanlar kalır.'
        : `"${name}" yarışmasını artık yönetemez. Yazdığı puanlar kalır.`,
      actionLabel: 'Görevden al',
      failure: (err) => staffProblem(err, 'Görevli çıkarılamadı'),
      focusAfter: () => staff.place.current,
      onConfirm: async () => {
        try {
          await competitionsApi.revokeStaff(id, row.userId);
        } catch (err) {
          // Taken back by another organizer meanwhile: what was asked for is so
          if (!(err instanceof ProblemError && err.code === 'staff_not_found')) throw err;
        }
        await changed();
        notify.success(`${row.name} görevden alındı`);
      },
    });
  }

  if (!assigns && !staff.error && !staff.found?.length) return null;

  return (
    <div ref={staff.place} tabIndex={-1} className="outline-hidden">
      <ObjectCard
        title="Görevliler"
        action={
          // A cancelled one takes nobody new; taking back works in every status
          assigns && competition.status !== 'cancelled' ? (
            <ActionButton
              icon={Plus}
              label="Görevli ekle"
              showLabel
              onClick={() => setAdding(true)}
            />
          ) : undefined
        }
      >
        {staff.error ? (
          <ReadFailure
            message={staffProblem(staff.error, 'Görevliler yüklenemedi')}
            onRetry={staff.retry}
          />
        ) : staff.found === null ? (
          <PageSkeleton variant="list" />
        ) : staff.found.length ? (
          <ul className="divide-border-subtle divide-y">
            {staff.found.map((row) => (
              <li key={row.userId} className="flex items-center gap-3 py-2">
                <div className="min-w-0 flex-1">
                  <p className="text-foreground flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                    <span className="min-w-0 break-words">{row.name}</span>
                    {ENDED[row.status] ? (
                      <StatusChip kind="passive" label={ENDED[row.status]} />
                    ) : row.status === 'unknown' ? (
                      <StatusChip kind="neutral" label="Durumu okunamadı" />
                    ) : null}
                  </p>
                  <p className={cn('text-subtle-foreground break-words', TEXT_SECONDARY)}>
                    {row.grantedByName} atadı, {DAY.format(new Date(row.grantedAt))} ·{' '}
                    {rightLine(row)}
                  </p>
                </div>
                {assigns ? (
                  <ActionButton
                    icon={X}
                    label={`${row.name}: görevden al`}
                    onClick={() => askRevoke(row)}
                  />
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <p className={cn('text-subtle-foreground', TEXT_SECONDARY)}>Görevli yok</p>
        )}
      </ObjectCard>
      {assigns ? (
        <AddStaff
          competition={competition}
          eventDated={eventDated}
          open={adding}
          onClose={() => setAdding(false)}
          onAdded={changed}
        />
      ) : null}
      {dialog}
    </div>
  );
}

/** A Member looked for by name, then asked about: the right is given at once. */
function AddStaff({
  competition: { id, name },
  eventDated,
  open,
  onClose,
  onAdded,
}: {
  competition: Competition;
  eventDated?: boolean;
  open: boolean;
  onClose: () => void;
  onAdded: () => Promise<unknown>;
}) {
  const notify = useNotify();
  const [confirm, dialog] = useConfirm();
  const [query, setQuery] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [already, setAlready] = useState<string | null>(null);
  const search = usePickerSearch(
    open,
    query,
    async (typed) => {
      try {
        return await competitionsApi.staffCandidates(id, typed);
      } catch (err) {
        setProblem(staffProblem(err, 'Kişiler aranamadı'));
        throw err;
      }
    },
    MEMBER_CANDIDATE_MIN,
  );

  function type(next: string) {
    setQuery(next);
    setAlready(null);
  }

  function close() {
    type('');
    onClose();
  }

  function pick(userId: string) {
    const person = search.people.find((one) => one.userId === userId);
    if (!person) return;
    if (person.staff) {
      setAlready(`${person.name} zaten görevli.`);
      return;
    }
    setAlready(null);
    confirm({
      title: `${person.name} görevli olsun mu?`,
      description: `"${name}" yarışmasını yönetir: katılımcı ekler, puan yazar, sonucu ilan eder. Etkinliğin geri kalanını göremez. ${endsText(eventDated)}`,
      actionLabel: 'Görevli yap',
      destructive: false,
      closesDrawer: true,
      failure: (err) => staffProblem(err, 'Görevli eklenemedi'),
      onConfirm: async () => {
        await competitionsApi.grantStaff(id, userId);
        close();
        notify.success(`${person.name} görevli oldu`);
        await onAdded();
      },
    });
  }

  return (
    <PickerDrawer
      open={open}
      onClose={close}
      title="Görevli ekle"
      query={query}
      onQuery={type}
      placeholder="Ad ya da soyad"
      loading={search.loading}
      failed={search.failed}
      error={search.failed ? problem : already}
      options={search.people.map((person) => ({
        id: person.userId,
        title: person.name,
        subtitle: person.email,
        marker: person.staff ? 'Görevli' : undefined,
      }))}
      emptyMessage={search.ready ? 'Kişi bulunamadı' : MEMBER_CANDIDATE_HINT}
      onPick={pick}
    >
      {dialog}
    </PickerDrawer>
  );
}
