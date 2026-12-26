'use client';

import { DataListTitle, MenuItem, Notice, type DataListColumn } from '@skylab-kulubu/skylcn-ui';
import { Ban, CalendarCog, CalendarPlus, Mail, RefreshCw, UserPlus } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActionButton } from '@/components/chrome/ActionButton';
import { DataList } from '@/components/chrome/DataList';
import { ListPage, RowMenu, SummaryStrip } from '@/components/chrome/ListPage';
import { ListToolbar } from '@/components/chrome/ListToolbar';
import { Command, CommandBar } from '@/components/chrome/object-page/CommandBar';
import { PageSkeleton } from '@/components/chrome/PageSkeleton';
import { EmptyState, Forbidden } from '@/components/chrome/PageState';
import { Select } from '@/components/chrome/Select';
import { StatusChip } from '@/components/chrome/StatusChip';
import { ProblemError } from '@/lib/api/core';
import { dropCoreReads } from '@/lib/api/core-read-cache';
import {
  membershipsApi,
  type Membership,
  type MembershipPage,
  type MembershipYearSummary,
} from '@/lib/api/memberships';
import { useCapabilities } from '@/lib/capabilities-context';
import {
  lira,
  mailProblem,
  membershipProblem,
  METHOD_LABELS,
  missingNextYear,
  nameOr,
  onDay,
  recordedOwn,
  STATE_CHIPS,
  yearName,
} from '@/lib/club-membership';
import { formatDay, todayInTurkey } from '@/lib/subject-requests';
import { TEXT_SECONDARY } from '@/lib/ui/type-scale';
import { useConfirm } from '@/lib/ui/use-confirm';
import { useListParams } from '@/lib/ui/use-list-params';
import { useNotify } from '@/lib/ui/use-notify';
import { useAppCan } from '@/lib/use-app-can';
import { RecordDrawer } from './_parts/RecordDrawer';
import { useRenewalMail } from './_parts/use-renewal-mail';
import { YearDrawer, YearSettingsDrawer } from './_parts/YearDrawer';

const TITLE = 'Üyelik';
const YEAR_PARAM = 'yil';

const VIEWS = ['active', 'unlinked', 'duplicate', 'cancelled'] as const;
type View = (typeof VIEWS)[number];

const EMPTY: Record<View, string> = {
  active: 'Bu yıl için kayıt yok',
  unlinked: 'Hesabını açmamış üye yok',
  duplicate: 'Çift kayıt yok',
  cancelled: 'İptal edilen kayıt yok',
};

const NOT_OPENED = 'Üyelik yılı açılmadı.';
const WAITS_FOR_YK = 'YK açınca kayıt yapabilirsin.';

/** The year is in the address like the list's search, so a link opens the same list. */
function writeYear(seasonId: string) {
  const url = new URL(window.location.href);
  if (seasonId) url.searchParams.set(YEAR_PARAM, seasonId);
  else url.searchParams.delete(YEAR_PARAM);
  url.searchParams.delete('page');
  window.history.replaceState(null, '', `${url.pathname}${url.search}`);
}

/**
 * Each duplicate with the record it repeats above it, to be told apart. core gives that record's
 * id alone; it stands, so it is among the year's members.
 */
async function withOriginals(duplicates: Membership[], seasonId: string): Promise<Membership[]> {
  const wanted = new Set(duplicates.flatMap((row) => row.duplicateOf ?? []));
  const originals = new Map<string, Membership>();
  for (let page = 1; originals.size < wanted.size; page += 1) {
    const read = await membershipsApi.list({ seasonId, state: 'active', q: '', page, size: 100 });
    for (const row of read.items) if (wanted.has(row.id)) originals.set(row.id, row);
    if (page * 100 >= read.total) break;
  }
  const rows = new Map<string, Membership>();
  for (const row of duplicates) {
    const original = originals.get(row.duplicateOf ?? '');
    if (original && !rows.has(original.id)) {
      rows.set(original.id, original);
      for (const same of duplicates) {
        if (same.duplicateOf === original.id) rows.set(same.id, same);
      }
    }
    rows.set(row.id, row);
  }
  return [...rows.values()];
}

/** When and by whom a record was cancelled: "26.12.2026 · Elif Kaya". */
const cancelledLine = (row: Membership) =>
  row.cancelledAt
    ? `${formatDay(todayInTurkey(new Date(row.cancelledAt)))} · ${nameOr(row.cancelledBy)}`
    : '';

/**
 * Üyelik (core docs/club-membership.md): who paid a year's fee, and to whom. Whoever records the
 * payments writes them here; ADMIN, YK and DK also see how much each receiver took.
 */
export default function MembershipsPage() {
  const capabilities = useCapabilities();
  const can = useAppCan(false);
  const canRead = can('membership.read');
  const canRecord = can('membership.record');
  // False too while core sends no membership mails
  const canMail = can('membership.mail');
  const canManage = can('membership.manage');
  const notify = useNotify();
  const [confirm, confirmDialog, confirming] = useConfirm();
  const [params, setParams] = useListParams({ view: 'active' });
  const view = VIEWS.find((one) => one === params.view) ?? 'active';
  const asked = useSearchParams()?.get(YEAR_PARAM) ?? '';

  const [years, setYears] = useState<MembershipYearSummary[] | null>(null);
  const [yearsFailed, setYearsFailed] = useState<string | null>(null);
  const [list, setList] = useState<{ of: string; page: MembershipPage } | null>(null);
  const [listFailed, setListFailed] = useState<{ of: string; message: string } | null>(null);
  const [recording, setRecording] = useState(false);
  /** The year whose settings are open; empty: one not opened yet. */
  const [setting, setSetting] = useState<string | null>(null);
  const commands = useRef<HTMLDivElement>(null);
  const [round, setRound] = useState(0);
  const reload = useCallback(() => {
    dropCoreReads('/v1/memberships');
    setRound((n) => n + 1);
  }, []);
  const yearsTurn = useRef(0);

  useEffect(() => {
    if (!canRead) return;
    yearsTurn.current += 1;
    const turn = yearsTurn.current;
    membershipsApi
      .years()
      .then((read) => {
        if (turn !== yearsTurn.current) return;
        setYears(read);
        setYearsFailed(null);
      })
      .catch((error: unknown) => {
        if (turn !== yearsTurn.current) return;
        setYearsFailed(membershipProblem(error, 'Üyelik yılları yüklenemedi.').message);
      });
  }, [canRead, round]);

  const started = (years ?? []).filter((year) => year.state !== 'upcoming');
  const current = started.find((year) => year.state === 'current');
  const year = started.find((one) => one.seasonId === asked) ?? current;
  const seasonId = year?.seasonId ?? '';
  const renewal = useRenewalMail({
    // False too while core does not send the mail
    may: can('membership.renewalMail'),
    years: started,
    round,
    confirm,
    elsewhere: recording || setting !== null || confirming,
    onSent: reload,
  });
  const { q, page, size } = params;
  // What the rows on screen answer; the same question asked again keeps them meanwhile
  const wanted = JSON.stringify([seasonId, view, q, page, size]);

  useEffect(() => {
    if (!seasonId) return;
    let left = false;
    membershipsApi
      .list({ seasonId, state: view, q, page, size })
      .then(async (read) => ({
        ...read,
        items: view === 'duplicate' ? await withOriginals(read.items, seasonId) : read.items,
      }))
      .then((read) => {
        if (left) return;
        const last = Math.max(1, Math.ceil(read.total / size));
        // The page's last row was taken from it: back to the last page there is
        if (page > last) {
          setParams({ page: last });
          return;
        }
        setList({ of: wanted, page: read });
        setListFailed(null);
      })
      .catch((error: unknown) => {
        if (left) return;
        setListFailed({
          of: wanted,
          message: membershipProblem(error, 'Kayıtlar yüklenemedi.').message,
        });
      });
    return () => {
      left = true;
    };
  }, [seasonId, view, q, page, size, wanted, round, setParams]);

  if (capabilities.status === 'loading') return <PageSkeleton />;
  if (!canRead) return <Forbidden pageTitle={TITLE} />;

  const shown = list?.of === wanted ? list.page : null;
  const failed = yearsFailed ?? (listFailed?.of === wanted ? listFailed.message : null);
  const loading = years === null || (Boolean(year) && !shown);

  function resend(row: Membership) {
    confirm({
      title: `${nameOr(row)}: hesap açma postası yeniden gönderilsin mi?`,
      description: row.email,
      actionLabel: 'Gönder',
      destructive: false,
      failure: mailProblem,
      onConfirm: async () => {
        await membershipsApi.resendMail(row.id);
        notify.success('Posta gönderiliyor');
      },
    });
  }

  function cancel(row: Membership) {
    const of = years?.find((one) => one.seasonId === row.seasonId);
    const rows = shown?.items ?? [];
    // The person stays a member by their other record: the one repeated, or the one repeating it
    const other = row.state === 'duplicate' || rows.some((one) => one.duplicateOf === row.id);
    // A duplicate that is not on this page may be this person's
    const maybe =
      !other && (of?.duplicates ?? 0) > rows.filter((one) => one.state === 'duplicate').length;
    const member = `${of ? yearName(of) : 'bu yıl'} üyesi sayılmaz`;
    const effect = other
      ? 'Öteki kaydı kalır, üyeliği sürer'
      : maybe
        ? `Başka kaydı yoksa artık ${member}`
        : `Artık ${member}`;
    // core tells whoever stops being a member; an erased person has no address
    const told = canMail && !other && Boolean(row.userId || row.email);
    const mail = told ? `${maybe ? 'Üyeliği biterse kişiye' : 'Kişiye'} posta gider. ` : '';
    confirm({
      title: `${nameOr(row)}: kayıt iptal edilsin mi?`,
      description:
        `${effect}; ${lira(row.amountKurus)} toplamdan düşer. ${mail}İptal geri alınmaz. ` +
        'Yalnız yanlış girilen kayıt için. Vazgeçen kişi için kullanma: ücret geri verilmez, yıl sonuna kadar üye kalır.',
      actionLabel: 'Kaydı iptal et',
      failure: (error) =>
        error instanceof ProblemError
          ? membershipProblem(error, 'İptal edilemedi. Yeniden dene.').message
          : 'Yanıt gelmedi; kayıt iptal edilmiş olabilir. Yeniden deneyebilirsin.',
      focusAfter: () => commands.current?.querySelector('button'),
      onConfirm: async () => {
        try {
          await membershipsApi.cancel(row.id);
        } catch (error) {
          // An earlier try whose answer was lost, or someone else: it is cancelled either way
          if (!(error instanceof ProblemError) || error.code !== 'membership_already_cancelled') {
            throw error;
          }
        } finally {
          reload();
        }
        notify.success('Kayıt iptal edildi');
      },
    });
  }

  const columns: DataListColumn<Membership>[] = [
    {
      id: 'name',
      width: 'minmax(0,1fr)',
      header: 'Ad',
      cell: (row) => (
        <DataListTitle
          title={nameOr(row)}
          subtitle={
            <span className={`${TEXT_SECONDARY} min-w-0`}>
              <span className="block wrap-anywhere">{row.email}</span>
              {/* What a narrow screen has no column for, the row tells itself */}
              <span className="block md:hidden">
                {formatDay(row.receivedOn)} · {METHOD_LABELS[row.method]}, {nameOr(row.receivedBy)}
              </span>
              <span className="hidden md:block lg:hidden">
                Parayı alan: {nameOr(row.receivedBy)}
              </span>
              <span className="block xl:hidden">
                {recordedOwn(row) ? 'Kendi kaydını işledi' : `İşleyen: ${nameOr(row.recordedBy)}`}
              </span>
            </span>
          }
        />
      ),
    },
    {
      id: 'day',
      width: '6rem',
      from: 'md',
      header: 'Gün',
      cell: (row) => (
        <span className="text-secondary-foreground text-[13px]/5 tabular-nums">
          {formatDay(row.receivedOn)}
        </span>
      ),
    },
    {
      id: 'payment',
      width: '8rem',
      from: 'md',
      header: 'Ödeme',
      cell: (row) => (
        <span className="text-secondary-foreground text-[13px]/5 tabular-nums">
          {METHOD_LABELS[row.method]} · {lira(row.amountKurus)}
        </span>
      ),
    },
    {
      id: 'receiver',
      width: '9rem',
      from: 'lg',
      header: 'Parayı alan',
      cell: (row) => (
        <span className="text-secondary-foreground truncate text-[13px]/5">
          {nameOr(row.receivedBy)}
        </span>
      ),
    },
    {
      id: 'recorder',
      width: '10rem',
      from: 'xl',
      header: 'İşleyen',
      cell: (row) => (
        <span className="text-secondary-foreground truncate text-[13px]/5">
          {recordedOwn(row) ? 'Kendi kaydını işledi' : nameOr(row.recordedBy)}
        </span>
      ),
    },
    {
      id: 'state',
      width: { base: 'auto', sm: view === 'cancelled' ? '12rem' : '9rem' },
      align: 'end',
      header: 'Durum',
      cell: (row) => (
        <div className="flex flex-col items-end gap-0.5">
          <StatusChip kind={STATE_CHIPS[row.state].kind} label={STATE_CHIPS[row.state].label} />
          {row.state === 'cancelled' ? (
            <span className="text-subtle-foreground text-xs">{cancelledLine(row)}</span>
          ) : null}
        </div>
      ),
    },
    ...(canMail || canManage
      ? [
          {
            id: 'actions',
            width: '2.5rem',
            align: 'end' as const,
            label: 'Eylemler',
            interactive: true,
            cell: (row: Membership) => {
              const mails = canMail && row.state === 'unlinked' && Boolean(row.email);
              const cancels = canManage && row.state !== 'cancelled';
              return mails || cancels ? (
                <RowMenu rowName={nameOr(row)}>
                  {mails ? (
                    <MenuItem icon={Mail} onClick={() => resend(row)}>
                      Postayı yeniden gönder
                    </MenuItem>
                  ) : null}
                  {cancels ? (
                    <MenuItem icon={Ban} destructive onClick={() => cancel(row)}>
                      Yanlış kaydı iptal et
                    </MenuItem>
                  ) : null}
                </RowMenu>
              ) : null;
            },
          },
        ]
      : []),
  ];

  const summary = year ? (
    <div className="flex flex-col gap-2">
      <SummaryStrip
        items={[
          {
            key: 'members',
            label: 'Üye',
            value: year.members,
            active: view === 'active',
            onSelect: () => setParams({ view: 'active' }),
          },
          { key: 'amount', label: 'Toplam', value: lira(year.amountKurus) },
          {
            key: 'unlinked',
            label: 'Hesabını açmamış',
            value: year.unlinked,
            active: view === 'unlinked',
            onSelect: () => setParams({ view: 'unlinked' }),
          },
        ]}
      />
      {/* The desk sees who took each payment; how much each took is for YK, ADMIN and DK */}
      {(canManage || !canRecord) && year.receivers.length ? (
        <SummaryStrip
          label="Parayı alana göre toplam"
          items={year.receivers.map(({ receiver, payments, amountKurus }) => ({
            key: receiver?.id ?? 'erased',
            label: nameOr(receiver),
            value: lira(amountKurus),
            hint: `${payments} ödeme`,
          }))}
        />
      ) : null}
      {/* The mail is this year's, whichever year's figures are shown */}
      {year.seasonId === current?.seasonId ? renewal.lastSending : null}
    </div>
  ) : null;

  // Only who sets the years is given one that has not begun
  const upcoming = years?.findLast((one) => one.state === 'upcoming');
  const begins = (one: MembershipYearSummary) => `${yearName(one)} ${onDay(one.startsOn)} başlar.`;
  const missing = canManage ? missingNextYear(years ?? [], todayInTurkey()) : null;
  const openYear = (
    <ActionButton
      variant="primary"
      icon={CalendarPlus}
      label="Yıl aç"
      onClick={() => setSetting('')}
    />
  );
  // A year that is over does not change: its settings are only read
  const changeable = year?.state === 'current' ? year : (current ?? upcoming);
  const settable = canManage ? changeable : canRecord ? undefined : year;

  const content = failed ? (
    <EmptyState kind="failed" title={failed} onRetry={reload} />
  ) : years && !started.length ? (
    <EmptyState
      kind="first-use"
      title={upcoming ? begins(upcoming) : NOT_OPENED}
      action={
        canManage ? (
          upcoming ? null : (
            openYear
          )
        ) : canRecord ? (
          <p className={`text-muted-foreground ${TEXT_SECONDARY}`}>{WAITS_FOR_YK}</p>
        ) : null
      }
    />
  ) : years && !year ? (
    <EmptyState kind="first-use" title="Listeyi görmek için yıl seç" />
  ) : shown && !shown.items.length ? (
    q.trim() ? (
      <EmptyState kind="no-results" onClear={() => setParams({ q: '' })} />
    ) : (
      <EmptyState kind="first-use" title={EMPTY[view]} />
    )
  ) : (
    <DataList
      columns={columns}
      rows={shown?.items ?? []}
      getRowId={(row) => row.id}
      rowLabel={(row) => nameOr(row)}
      loading={loading}
      skeletonRows={6}
    />
  );

  return (
    <ListPage
      title={TITLE}
      commands={
        <div ref={commands} className="contents">
          <CommandBar label="Üyelik komutları">
            {canRecord && started.length ? (
              <Command
                primary
                icon={UserPlus}
                label="Üye kaydet"
                onClick={() => setRecording(true)}
              />
            ) : null}
            {settable ? (
              <Command
                icon={CalendarCog}
                label="Yıl ayarı"
                onClick={() => setSetting(settable.seasonId)}
              />
            ) : null}
            {renewal.command}
            <Command icon={RefreshCw} label="Yenile" onClick={reload} />
          </CommandBar>
        </div>
      }
      summary={
        started.length && (!current || missing) ? (
          <div className="flex flex-col gap-3">
            <Notice
              tone="warning"
              title={missing ? `${missing} açılmadı.` : 'Bu yılın üyeliği açılmadı.'}
              action={canManage && !upcoming ? openYear : undefined}
            >
              {canManage
                ? current
                  ? `Bu yıl ${onDay(current.endsOn)} bitiyor.`
                  : upcoming
                    ? begins(upcoming)
                    : null
                : canRecord
                  ? WAITS_FOR_YK
                  : null}
            </Notice>
            {summary}
          </div>
        ) : (
          summary
        )
      }
      toolbar={
        started.length ? (
          <ListToolbar
            query={q}
            onQuery={(next) => setParams({ q: next })}
            commitDelay={250}
            placeholder="Ad, e-posta"
            searchLabel="Üye ara"
            viewsLabel="Kayıtlar"
            views={
              year
                ? [
                    { value: 'active', label: 'Üyeler', count: year.members },
                    { value: 'unlinked', label: 'Hesabını açmamış', count: year.unlinked },
                    { value: 'duplicate', label: 'Çift kayıt', count: year.duplicates },
                    { value: 'cancelled', label: 'İptal edilen', count: year.cancelled },
                  ]
                : undefined
            }
            view={view}
            onView={(next) => setParams({ view: next })}
          >
            <Select
              size="sm"
              aria-label="Üyelik yılı"
              className="w-40"
              value={seasonId}
              onChange={(change) => {
                const chosen = change.target.value;
                writeYear(chosen === current?.seasonId ? '' : chosen);
              }}
            >
              {year ? null : <option value="">Yıl seç</option>}
              {started.map((one) => (
                <option key={one.seasonId} value={one.seasonId}>
                  {yearName(one)}
                </option>
              ))}
            </Select>
          </ListToolbar>
        ) : null
      }
      paging={
        year && !failed
          ? {
              total: shown?.total ?? 0,
              page,
              pageSize: size,
              onPage: (next) => setParams({ page: next }),
              onPageSize: (next) => setParams({ size: next }),
              noun: view === 'duplicate' ? 'çift kayıt' : undefined,
            }
          : undefined
      }
    >
      {content}
      {canRecord ? (
        <RecordDrawer
          open={recording}
          years={started}
          onClose={() => setRecording(false)}
          onRecorded={reload}
        />
      ) : null}
      {canManage ? (
        <YearDrawer
          open={setting !== null}
          initial={setting ?? ''}
          years={years ?? []}
          onClose={() => setSetting(null)}
          onSaved={reload}
          focusAfter={() => commands.current?.querySelector('button') ?? null}
        />
      ) : year ? (
        <YearSettingsDrawer year={year} open={setting !== null} onClose={() => setSetting(null)} />
      ) : null}
      {confirmDialog}
    </ListPage>
  );
}
