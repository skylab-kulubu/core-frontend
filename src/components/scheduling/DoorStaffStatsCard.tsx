'use client';

import { Button, StatCard } from '@skylab-kulubu/skylcn-ui';
import { BarChart } from '@skylab-kulubu/skylcn-ui/charts';
import { DataTable, type DataTableColumn } from '@skylab-kulubu/skylcn-ui/data-table';
import { DoorOpen, ListChecks, Undo2, UserPlus } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { StateCard } from '@/components/chrome/StateCard';
import { ReportDownload } from '@/components/scheduling/exports/ExportMenu';
import { EventCardFrame } from '@/components/scheduling/settings/EventSettingsCard';
import { ProblemError } from '@/lib/api/core';
import { doorStaffApi, type DoorStaffRow, type DoorStaffStats } from '@/lib/api/door-staff';
import { coreProblemMessage } from '@/lib/core-problems';
import {
  doorHourRows,
  doorPeakHour,
  doorSpan,
  doorStaffName,
  doorTotals,
} from '@/lib/door-staff-stats';
import { BUTTON_TEXT, TEXT_SECONDARY } from '@/lib/ui/type-scale';

export const DOOR_STATS_CARD = 'kapi-istatistik';

const SERIES = {
  scan: { label: 'Tarama' },
  desk: { label: 'Masa' },
  walkIn: { label: 'Kapıda kayıt' },
};

/**
 * Kim kaç kişi kaydetti: the event's door work per door staff (core docs/door-staff-stats.md).
 * Who reads the event's tickets sees every row and downloads them; its door staff see their own.
 */
export function DoorStaffStatsCard({
  eventId,
  eventName,
  canExport,
}: {
  eventId: string;
  eventName: string;
  /** The reader may download the event's reports (reads its tickets). */
  canExport: boolean;
}) {
  const [stats, setStats] = useState<DoorStaffStats | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [forbidden, setForbidden] = useState(false);

  const read = useCallback(async () => {
    setFailed(null);
    try {
      setStats(await doorStaffApi.stats(eventId));
    } catch (cause) {
      // 403: not the caller's to read; 404: a core without the counts yet. The card stays away.
      if (cause instanceof ProblemError && (cause.status === 403 || cause.status === 404)) {
        setForbidden(true);
      } else setFailed(coreProblemMessage(cause, 'Kapı sayıları okunamadı.'));
    }
  }, [eventId]);

  useEffect(() => {
    void read();
  }, [read]);

  if (forbidden) return null;
  const self = stats?.scope === 'self';
  const title = self ? 'Kapıdaki işlemlerin' : 'Kim kaç kişi kaydetti';
  const action =
    canExport && stats && !self ? (
      <ReportDownload eventId={eventId} eventName={eventName} report="door_staff" label="İndir" />
    ) : undefined;

  return (
    <EventCardFrame id={DOOR_STATS_CARD} title={title} action={action}>
      {failed ? (
        <div className="flex flex-wrap items-center gap-2">
          <p role="alert" className={`text-destructive ${TEXT_SECONDARY}`}>
            {failed}
          </p>
          <Button className={BUTTON_TEXT} size="sm" variant="outline" onClick={() => void read()}>
            Tekrar dene
          </Button>
        </div>
      ) : !stats ? (
        <StateCard title="Yükleniyor…" isLoading />
      ) : stats.staff.length === 0 ? (
        <p className={`text-secondary-foreground ${TEXT_SECONDARY}`}>
          {self ? 'Bu etkinlikte kapıda kayıt yazmadın.' : 'Kapıda henüz kayıt yok.'}
        </p>
      ) : (
        <DoorStaffBody stats={stats} />
      )}
    </EventCardFrame>
  );
}

function DoorStaffBody({ stats }: { stats: DoorStaffStats }) {
  const totals = useMemo(() => doorTotals(stats), [stats]);
  const self = stats.scope === 'self';
  // Short headers, so that the table fits the card on a phone and beside the menu on a desktop.
  const columns: DataTableColumn<DoorStaffRow>[] = [
    {
      id: 'name',
      header: 'Görevli',
      value: (row) => doorStaffName(row),
      sortable: true,
      hideable: false,
    },
    {
      id: 'people',
      header: 'Kişi',
      value: (row) => row.people.total,
      sortable: true,
      align: 'end',
      hideable: false,
    },
    {
      id: 'walkIns',
      header: 'Kapıda kayıt',
      value: (row) => row.walkIns,
      sortable: true,
      align: 'end',
    },
    {
      id: 'checkIns',
      header: 'Yoklama',
      value: (row) => row.checkIns.total,
      sortable: true,
      align: 'end',
      from: 'sm',
    },
    {
      id: 'undone',
      header: 'Geri alınan',
      value: (row) => row.undone,
      sortable: true,
      align: 'end',
      from: 'md',
    },
    {
      id: 'span',
      header: 'İlk – son',
      value: (row) => row.firstAt ?? '',
      sortable: true,
      from: 'md',
      cell: (row) => (
        <span className="whitespace-nowrap tabular-nums">{doorSpan(row.firstAt, row.lastAt)}</span>
      ),
    },
  ];
  // Core counts the people (docs/door-staff-stats.md "People, not marks"); the panel only shows
  // them. Most first, the table's default order too; each bar adds up to the row's Kişi.
  const staff = [...stats.staff].sort((a, b) => b.people.total - a.people.total);
  const chart = staff
    .filter((row) => row.people.total > 0)
    .map((row) => ({
      name: doorStaffName(row),
      scan: row.people.scan,
      desk: row.people.desk,
      walkIn: row.people.walkIn,
    }));

  return (
    <div className="flex min-w-0 flex-col gap-4">
      {!self ? (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatCard
            label="Kişi"
            value={totals.people}
            icon={DoorOpen}
            hint={`${totals.staff} görevli`}
          />
          <StatCard label="Kapıda kayıt" value={totals.walkIns} icon={UserPlus} />
          <StatCard label="Oturum yoklaması" value={totals.checkIns} icon={ListChecks} />
          <StatCard label="Geri alınan" value={totals.undone} icon={Undo2} />
        </div>
      ) : null}
      {chart.length > 1 ? (
        <BarChart
          className="min-w-0"
          title="Görevli başına"
          hideTitle
          framed={false}
          orientation="horizontal"
          stacked
          palette="categorical"
          data={chart}
          x="name"
          xLabel="Görevli"
          series={SERIES}
          height={Math.max(120, chart.length * 36)}
        />
      ) : null}
      <DataTable
        aria-label="Kapı görevlileri"
        data={staff}
        columns={columns}
        getRowId={(row) => row.userId}
        searchPlaceholder="Görevli"
        detailTitle={(row) => doorStaffName(row)}
        renderDetail={(row) => <DoorStaffDetail row={row} />}
      />
      {!self ? <OthersNote totals={totals} /> : null}
    </div>
  );
}

function DoorStaffDetail({ row }: { row: DoorStaffRow }) {
  const peak = doorPeakHour(row);
  const lines: [string, string | number][] = [
    ['Kişi', row.people.total],
    ['Alana giriş', row.entries.total],
    ['· tarama', row.entries.scan],
    ['· masa', row.entries.desk],
    ['· kapıda kayıtla', row.entries.walkIn],
    ['Kapıda kayıt (bilet)', row.walkIns],
    ['Oturum yoklaması', row.checkIns.total],
    ['· tarama', row.checkIns.scan],
    ['· masa', row.checkIns.desk],
    ['Geri alınan', row.undone],
    ['Geri aldığı', row.undid],
    ['İlk – son', doorSpan(row.firstAt, row.lastAt)],
  ];
  if (peak) lines.push(['En yoğun saat', peak]);
  return (
    <div className="flex flex-col gap-4">
      <dl className={`grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 ${TEXT_SECONDARY}`}>
        {lines.map(([label, value], i) => (
          <div key={`${label}-${i}`} className="contents">
            <dt className="text-secondary-foreground">{label}</dt>
            <dd className="text-foreground text-right tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      {row.hours.length > 0 ? (
        <BarChart
          title="Saat saat"
          framed={false}
          compact
          data={doorHourRows(row)}
          x="hour"
          xLabel="Saat"
          series={{ count: { label: 'Kişi' } }}
        />
      ) : null}
    </div>
  );
}

function OthersNote({ totals }: { totals: ReturnType<typeof doorTotals> }) {
  const own = totals.selfEntries + totals.selfCheckIns;
  const unknown = totals.unattributedEntries + totals.unattributedCheckIns;
  if (own === 0 && unknown === 0) return null;
  return (
    <ul className={`text-secondary-foreground flex flex-col gap-1 ${TEXT_SECONDARY}`}>
      {own > 0 ? (
        <li>
          Katılımcının kendi okuttuğu oturum QR’ı: {totals.selfEntries} alana giriş,{' '}
          {totals.selfCheckIns} oturum yoklaması.
        </li>
      ) : null}
      {unknown > 0 ? (
        <li>
          Yazanı bilinmeyen: {totals.unattributedEntries} alana giriş, {totals.unattributedCheckIns}{' '}
          oturum yoklaması. Bu özellikten önceki oturum yoklamalarında yazan tutulmuyordu.
        </li>
      ) : null}
    </ul>
  );
}
