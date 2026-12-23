'use client';

import { MenuItem, cn } from '@skylab-kulubu/skylcn-ui';
import { Link2, Unlink } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Drawer } from '@/components/chrome/Drawer';
import { Field } from '@/components/chrome/Field';
import { FieldLabel } from '@/components/chrome/FieldLabel';
import { SaveButton } from '@/components/chrome/SaveButton';
import { Select } from '@/components/chrome/Select';
import { ReadFailure, useRead } from '@/components/scheduling/CompetitionAdjustments';
import { ProblemError } from '@/lib/api/core';
import { competitionsApi, type Competition } from '@/lib/api/competitions';
import type { CoreEvent } from '@/lib/api/events';
import { seriesApi, type Series } from '@/lib/api/series';
import { teamsApi, type PublicTeam } from '@/lib/api/teams';
import { coreProblemMessage } from '@/lib/core-problems';
import { seriesHref, seriesTakes } from '@/lib/series-view';
import type { ConfirmRequest } from '@/lib/ui/use-confirm';
import { useNotify } from '@/lib/ui/use-notify';
import { TEXT_SECONDARY } from '@/lib/ui/type-scale';

/** What a Series asks of the Event. */
export type SeriesEvent = Pick<CoreEvent, 'id' | 'name' | 'ownerTeam' | 'status' | 'startDate'>;

const readSeries = () => seriesApi.list('all');
const readTeams = () => teamsApi.ownerTeams();
const quoted = (series: Series) => `"${series.name}"`;

/**
 * What putting the Competition into `to` does (core docs "What counts"): nothing of the table is
 * stored, so the last published version counts from the next read on, while the Competition's own
 * result stays as it is.
 */
export function attachEffect(
  { entrantMode, latestResult }: Competition,
  to: Series,
  from: Series | undefined,
  event: SeriesEvent,
): string {
  const enters = !latestResult
    ? `Sonuç ilan edilince ${quoted(to)} tablosuna girer.`
    : event.status === 'draft'
      ? `İlan edilen son sonuç, etkinlik yayımlanınca ${quoted(to)} tablosuna girer.`
      : `İlan edilen son sonuç (sürüm ${latestResult.version}) ${quoted(to)} tablosuna hemen girer.`;
  return [
    enters,
    from && latestResult ? `${quoted(from)} tablosundan hemen çıkar.` : null,
    latestResult && !event.startDate
      ? 'Etkinliğin tarihi olmadığı için hiçbir döneme girmez.'
      : null,
    // core matches people from one Competition to the next, not teams
    entrantMode === 'individual'
      ? null
      : 'Takımlar her yarışmada ayrı satır olur; puanları toplanmaz.',
    'Yarışmanın puanları ve ilan edilen sonucu değişmez.',
  ]
    .filter(Boolean)
    .join(' ');
}

/** What taking the Competition out of its Series does. */
export const detachEffect = ({ latestResult }: Competition) =>
  latestResult
    ? 'İlan edilen sonucu serinin tablosundan hemen çıkar. Yarışma, puanları ve ilan edilen sonucu kalır; yeniden bağlanabilir.'
    : 'Yarışma ve puanları kalır; sonucu ilan edilince serinin tablosuna girmez.';

/**
 * The Series side of an Event's Yarışma tab: which Series the open Competition is in, opening one
 * in a Series, and putting it into one or taking it out. `event` is null over a core without
 * Series: nothing is read or drawn.
 */
export function useCompetitionSeries({
  event,
  competition,
  canManage,
  confirm,
  onChanged,
  onOpened,
}: {
  event: SeriesEvent | null;
  competition: Competition | null;
  /** Manages the Event's Competitions; opening one in a Series asks this and its `can.attach`. */
  canManage: boolean;
  confirm: (request: ConfirmRequest) => void;
  onChanged: (competition: Competition) => void;
  onOpened: (competition: Competition) => void;
}): {
  /** "Seri: AGC", under the Competition's name. */
  line: ReactNode;
  /** Opens a Competition in a Series; null when there is none the person may put one in. */
  open: (() => void) | null;
  /** The Competition's own menu items. */
  items: ReactNode[];
  drawers: ReactNode;
  nameOf: (id: unknown) => string | undefined;
} {
  const notify = useNotify();
  const [drawer, setDrawer] = useState<'open' | 'attach' | null>(null);
  const inOne = Boolean(competition?.seriesId);
  const read = useRead<Series[]>(readSeries, event !== null && (canManage || inOne), event?.id);
  const all = read.found ?? [];
  const current = all.find((one) => one.id === competition?.seriesId);
  // core puts an Event into its own Team's Series, or into one of a Team above it; an Event of no
  // Team into none
  const eventTeam = event?.ownerTeam;
  const theirs = eventTeam ? all.filter((one) => one.can.attach && !one.archivedAt) : [];
  const teams = useRead<PublicTeam[]>(
    readTeams,
    theirs.some((one) => one.ownerTeam !== eventTeam),
    eventTeam,
  );
  const attachable = theirs
    .filter(
      (one) =>
        // Who may not read the Teams (403: a member who creates no Event) may put Competitions
        // into their own Teams' Series alone; core has the last word
        teams.error !== null || seriesTakes(one.ownerTeam, eventTeam ?? '', teams.found ?? []),
    )
    // Its own Team's first
    .sort((a, b) => Number(b.ownerTeam === eventTeam) - Number(a.ownerTeam === eventTeam));
  const others = attachable.filter((one) => one.id !== competition?.seriesId);
  const failed =
    read.error && !(read.error instanceof ProblemError && read.error.status === 404)
      ? read.error
      : null;

  function askDetach(target: Competition) {
    confirm({
      title: current
        ? `"${target.name}" ${quoted(current)} serisinden ayrılsın mı?`
        : `"${target.name}" seriden ayrılsın mı?`,
      description: detachEffect(target),
      actionLabel: 'Seriden ayır',
      failure: 'Yarışma seriden ayrılamadı',
      onConfirm: async () => {
        onChanged(await competitionsApi.setSeries(target.id, null));
        notify.success('Yarışma seriden ayrıldı');
      },
    });
  }

  const movable = competition?.can?.attachSeries === true && competition.status !== 'cancelled';
  const items =
    !event || !competition || !movable
      ? []
      : [
          others.length ? (
            <MenuItem key="series" icon={Link2} onClick={() => setDrawer('attach')}>
              {inOne ? 'Seriyi değiştir…' : 'Seriye bağla…'}
            </MenuItem>
          ) : null,
          inOne ? (
            <MenuItem key="no-series" icon={Unlink} onClick={() => askDetach(competition)}>
              Seriden ayır…
            </MenuItem>
          ) : null,
        ].filter(Boolean);

  const line =
    !event || !competition ? null : failed ? (
      <ReadFailure
        message={coreProblemMessage(failed, 'Seriler yüklenemedi')}
        onRetry={read.retry}
      />
    ) : inOne && read.found ? (
      <p className={cn('text-secondary-foreground', TEXT_SECONDARY)}>
        {current ? (
          <>
            Seri:{' '}
            <Link href={seriesHref(current.id)} className="underline">
              {current.name}
            </Link>
          </>
        ) : (
          'Başka bir ekibin serisine bağlı'
        )}
      </p>
    ) : null;

  return {
    line,
    open: event && canManage && attachable.length ? () => setDrawer('open') : null,
    items,
    nameOf: (id) => all.find((one) => one.id === id)?.name,
    drawers: event ? (
      <>
        <OpenInSeries
          event={event}
          series={attachable}
          open={drawer === 'open'}
          onClose={() => setDrawer(null)}
          onOpened={onOpened}
          onStale={read.read}
        />
        {competition ? (
          <AttachToSeries
            key={competition.id}
            event={event}
            competition={competition}
            from={current}
            series={others}
            open={drawer === 'attach'}
            onClose={() => setDrawer(null)}
            onSaved={onChanged}
            onStale={read.read}
          />
        ) : null}
      </>
    ) : null,
  };
}

/** Which of `series` is picked: the only one without asking. */
function useSeriesPick(series: Series[], open: boolean) {
  const [id, setId] = useState('');
  useEffect(() => {
    if (open) setId('');
  }, [open]);
  const picked = series.find((one) => one.id === id) ?? (series.length === 1 ? series[0] : null);
  const select = (
    <label className="block space-y-1">
      <FieldLabel>Seri</FieldLabel>
      <Select value={picked?.id ?? ''} onChange={(change) => setId(change.target.value)}>
        {series.length === 1 ? null : <option value="">Seçiniz</option>}
        {series.map((one) => (
          <option key={one.id} value={one.id}>
            {one.name} · {one.ownerTeam}
          </option>
        ))}
      </Select>
    </label>
  );
  return { picked, select, touched: id !== '' };
}

/** A form's one save: pending, refused in the form, its list read anew when it was out of date. */
function useSeriesSave(open: boolean, fallback: string, onStale: () => Promise<void>) {
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (open) setError(null);
  }, [open]);
  const save = async (write: () => Promise<void>) => {
    setError(null);
    setSaving(true);
    try {
      await write();
    } catch (cause) {
      setError(coreProblemMessage(cause, fallback));
      // Archived meanwhile, or no longer the person's to put one in
      if (cause instanceof ProblemError && (cause.status === 404 || cause.status === 403)) {
        await onStale();
      }
    } finally {
      setSaving(false);
    }
  };
  return { error, setError, saving, save };
}

function Refused({ children }: { children: string | null }) {
  return children ? (
    <p role="alert" className="text-destructive text-sm">
      {children}
    </p>
  ) : null;
}

/** "Seriye bağlı yarışma aç": the week's Competition in one step, named after its Event. */
function OpenInSeries({
  event,
  series,
  open,
  onClose,
  onOpened,
  onStale,
}: {
  event: SeriesEvent;
  series: Series[];
  open: boolean;
  onClose: () => void;
  onOpened: (competition: Competition) => void;
  onStale: () => Promise<void>;
}) {
  const [name, setName] = useState(event.name);
  const { picked, select, touched } = useSeriesPick(series, open);
  const { error, setError, saving, save } = useSeriesSave(open, 'Yarışma açılamadı', onStale);
  useEffect(() => {
    if (open) setName(event.name);
  }, [open, event.name]);

  function submit(form: FormEvent) {
    form.preventDefault();
    if (!picked) {
      setError('Seri seç.');
      return;
    }
    void save(async () => {
      onOpened(
        await seriesApi.openCompetition(picked.id, { eventId: event.id, name: name.trim() }),
      );
      onClose();
    });
  }

  return (
    <Drawer
      open={open}
      onClose={() => {
        if (!saving) onClose();
      }}
      title="Seriye bağlı yarışma aç"
      dirty={touched || name !== event.name}
    >
      <form className="space-y-3" noValidate onSubmit={submit}>
        {select}
        <label className="block space-y-1">
          <FieldLabel>Ad</FieldLabel>
          <Field
            value={name}
            maxLength={200}
            placeholder={event.name}
            onChange={(change) => setName(change.target.value)}
          />
        </label>
        <Refused>{error}</Refused>
        <SaveButton pending={saving}>Yarışmayı aç</SaveButton>
      </form>
    </Drawer>
  );
}

/** "Seriye bağla", or into another Series: what it changes is said before the button. */
function AttachToSeries({
  event,
  competition,
  from,
  series,
  open,
  onClose,
  onSaved,
  onStale,
}: {
  event: SeriesEvent;
  competition: Competition;
  /** The Series it is in now, when the reader may read it. */
  from: Series | undefined;
  series: Series[];
  open: boolean;
  onClose: () => void;
  onSaved: (competition: Competition) => void;
  onStale: () => Promise<void>;
}) {
  const notify = useNotify();
  const { picked, select, touched } = useSeriesPick(series, open);
  const { error, setError, saving, save } = useSeriesSave(open, 'Yarışma bağlanamadı', onStale);

  function submit(form: FormEvent) {
    form.preventDefault();
    if (!picked) {
      setError('Seri seç.');
      return;
    }
    void save(async () => {
      onSaved(await competitionsApi.setSeries(competition.id, picked.id));
      notify.success(`Yarışma ${quoted(picked)} serisine bağlandı`);
      onClose();
    });
  }

  return (
    <Drawer
      open={open}
      onClose={() => {
        if (!saving) onClose();
      }}
      title={competition.seriesId ? 'Seriyi değiştir' : 'Seriye bağla'}
      dirty={touched}
    >
      <form className="space-y-3" noValidate onSubmit={submit}>
        {select}
        {picked ? (
          <p className={cn('text-secondary-foreground', TEXT_SECONDARY)}>
            {attachEffect(competition, picked, from, event)}
          </p>
        ) : null}
        <Refused>{error}</Refused>
        <SaveButton pending={saving}>Bağla</SaveButton>
      </form>
    </Drawer>
  );
}
