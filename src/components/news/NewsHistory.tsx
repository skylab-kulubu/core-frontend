'use client';

import { Button, Notice, Timeline, type TimelineItem } from '@skylab-kulubu/skylcn-ui';
import {
  ArchiveRestore,
  ArchiveX,
  Check,
  CircleDot,
  CornerUpLeft,
  FilePlus2,
  GitCompare,
  Mail,
  MailX,
  Pin,
  PinOff,
  RotateCcw,
  Send,
  X,
} from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { ObjectCard } from '@/components/chrome/object-page/ObjectPage';
import { StatusChip } from '@/components/chrome/StatusChip';
import { NewsDiff } from '@/components/news/NewsDiff';
import { useSurfaceRegister } from '@/components/news/use-surface-register';
import {
  newsApi,
  type NewsCapabilities,
  type NewsEvent,
  type NewsKind,
  type NewsPeople,
  type NewsVersionSummary,
  type NewsView,
} from '@/lib/api/news';
import {
  ACTOR_BASIS,
  NEWS_EVENT_LABEL,
  VERSION_STATE,
  eventTone,
  isStaleNews,
  newsBase,
  newsProblemMessage,
  personName,
  surfaceNamer,
} from '@/lib/news-ui';
import { useConfirm } from '@/lib/ui/use-confirm';
import { useNotify } from '@/lib/ui/use-notify';
import { BUTTON_TEXT, TEXT_SECONDARY } from '@/lib/ui/type-scale';

const WHEN = new Intl.DateTimeFormat('tr-TR', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Europe/Istanbul',
});

function when(raw?: string | null): string {
  if (!raw) return '';
  const at = new Date(raw);
  return Number.isNaN(at.getTime()) ? '' : WHEN.format(at);
}

const EVENT_ICON: Record<string, TimelineItem['icon']> = {
  submitted: Send,
  forwarded: Send,
  approved: Check,
  published: Check,
  returned: CornerUpLeft,
  leader_returned: CornerUpLeft,
  rejected: X,
  leader_rejected: X,
  unpublished: ArchiveX,
  archived: ArchiveX,
  unarchived: ArchiveRestore,
  version_restored: RotateCcw,
  created: FilePlus2,
  email_sent: Mail,
  email_test: Mail,
  email_failed: MailX,
  email_cancelled: MailX,
  surface_requested: Send,
  surface_accepted: Check,
  surface_declined: X,
  surface_dropped: X,
  surface_removed: ArchiveX,
  surface_pinned: Pin,
  surface_unpinned: PinOff,
};

/** "Ad Soyad (lider)": who did it and on what ground; the system's rows say "Sistem". */
function actorText(event: NewsEvent, people: NewsPeople): string | null {
  if (event.actorBasis === 'system' || (!event.actorId && event.actorBasis !== 'import'))
    return 'Sistem';
  const name = personName(people, event.actorId);
  const basis = event.actorBasis ? ACTOR_BASIS[event.actorBasis] : undefined;
  if (name === '—') return basis ? basis.charAt(0).toLocaleUpperCase('tr') + basis.slice(1) : null;
  return basis ? `${name} (${basis})` : name;
}

/** An audit row as the timeline shows it: what, who, the note and the surfaces it named. */
export function eventItem(
  event: NewsEvent,
  people: NewsPeople,
  surfaceName: (key: string) => string,
): TimelineItem {
  const parts: string[] = [];
  const who = actorText(event, people);
  if (who) parts.push(who);
  if (event.versionNumber) parts.push(`Sürüm ${event.versionNumber}`);
  if (event.selfApproved) parts.push('kendi onayı');
  if (event.source === 'skyapp') parts.push("SkyApp'ten");
  if (event.surfaces?.length) parts.push(event.surfaces.map(surfaceName).join(', '));
  if (event.emailDecision === 'approved') parts.push('e-postayla');
  if (event.emailDecision === 'removed') parts.push('e-posta çıkarıldı');
  if (event.sync?.maybeSent === true) parts.push('gitmiş olabilir');
  // core writes the pin's end as the note: "until 2026-12-30T09:00:00Z"
  const pinnedUntil =
    event.kind === 'surface_pinned' ? when(event.note?.replace(/^until\s+/, '')) : '';
  return {
    id: event.id,
    title: NEWS_EVENT_LABEL[event.kind] ?? event.kind,
    description: (
      <>
        {parts.join(' · ')}
        {pinnedUntil ? (
          <span className="block">Bitiş: {pinnedUntil}</span>
        ) : event.note ? (
          <span className="block">Not: {event.note}</span>
        ) : null}
      </>
    ),
    time: when(event.occurredAt),
    icon: EVENT_ICON[event.kind] ?? CircleDot,
    tone: eventTone(event.kind),
  };
}

/** A version's who-and-when lines: sent, the Leader's review, YK's decision, out. */
function versionLines(version: NewsVersionSummary, people: NewsPeople): string[] {
  const lines: string[] = [];
  if (version.submittedAt)
    lines.push(
      `Gönderen: ${personName(people, version.submittedBy)} · ${when(version.submittedAt)}`,
    );
  if (version.leaderReviewedAt)
    lines.push(
      `Ön onay: ${personName(people, version.leaderReviewedBy)} · ${when(version.leaderReviewedAt)}`,
    );
  if (version.decidedAt) {
    const restricted = version.approval === 'restricted';
    lines.push(
      `${restricted ? 'Kısıtlayan' : 'Karar'}: ${personName(people, version.decidedBy)} · ${when(version.decidedAt)}${
        version.selfApproved ? ' · kendi onayı' : ''
      }`,
    );
  }
  if (version.publishedAt) lines.push(`Yayına girdi: ${when(version.publishedAt)}`);
  return lines;
}

/**
 * Geçmiş (ticket 15, spec §10.1–10.2): every version of the News, the latest first, with who
 * sent, reviewed and decided it; the difference of each from the one before; a new draft from
 * an old version (it goes to approval again); and the audit record, the latest first.
 * Whoever reads the News reads its history: its Leaders, its author, YK, ADMIN, DK.
 */
export function NewsHistory({
  view,
  kind,
  news,
  flash,
  onReload,
}: {
  view: NewsView;
  kind: NewsKind;
  news: NewsCapabilities;
  /** A line from the reload before, such as a restore that met a newer record. */
  flash?: string | null;
  /** Reads the record again (its revision moved on), with a line to show. */
  onReload: (flash?: string) => void;
}) {
  const router = useRouter();
  const notify = useNotify();
  const [confirm, confirmDialog] = useConfirm();
  const register = useSurfaceRegister();
  const [versions, setVersions] = useState<NewsVersionSummary[] | null>(null);
  const [events, setEvents] = useState<NewsEvent[] | null>(null);
  const [people, setPeople] = useState<NewsPeople>(view.people ?? {});
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<number | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const [list, audit] = await Promise.all([newsApi.versions(view.id), newsApi.events(view.id)]);
      setVersions(list.items ?? []);
      setEvents(audit.items ?? []);
      setPeople((current) => ({ ...current, ...list.people, ...audit.people }));
    } catch (err) {
      setVersions([]);
      setEvents([]);
      setError(newsProblemMessage(err, 'Geçmiş yüklenemedi'));
    }
  }, [view.id]);

  useEffect(() => {
    void load();
  }, [load]);

  const surfaceName = surfaceNamer(
    news?.surfaces,
    news?.requestableSurfaces,
    news?.sites,
    register,
  );
  const restorable = view.can.write === true && !view.archivedAt && !view.trashedAt;
  const base = newsBase(kind);

  function askRestore(version: NewsVersionSummary) {
    confirm({
      title: `Sürüm ${version.number}'den yeni taslak açılsın mı?`,
      description: view.draft
        ? 'Şu anki taslağın yerine geçer. Taslağı gönderince yeniden onaya gider.'
        : 'Taslağı gönderince yeniden onaya gider; yayındaki hâl o zamana kadar kalır.',
      actionLabel: 'Taslak aç',
      destructive: Boolean(view.draft),
      onConfirm: async () => {
        try {
          await newsApi.restoreVersion(view.id, version.number, view.revision);
        } catch (err) {
          // Written elsewhere since this page read it: read it again, then ask again
          if (isStaleNews(err)) {
            onReload(newsProblemMessage(err, 'Taslak açılamadı'));
            return;
          }
          throw err;
        }
        notify.success(`Sürüm ${version.number} taslak olarak açıldı`);
        router.push(`${base}/${view.id}`);
      },
      failure: (err) => newsProblemMessage(err, 'Taslak açılamadı'),
    });
  }

  if (error) {
    return (
      <p role="alert" className={`text-destructive ${TEXT_SECONDARY}`}>
        {error}
      </p>
    );
  }

  const timeline = [...(events ?? [])]
    .reverse()
    .map((event) => eventItem(event, people, surfaceName));

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
      {flash ? (
        <div className="lg:col-span-2">
          <Notice tone="warning" title={flash} />
        </div>
      ) : null}
      <ObjectCard title="Sürümler">
        {versions === null ? (
          <p className={`text-subtle-foreground ${TEXT_SECONDARY}`}>Yükleniyor…</p>
        ) : versions.length === 0 ? (
          <p className={`text-secondary-foreground ${TEXT_SECONDARY}`}>Henüz sürüm yok.</p>
        ) : (
          <ol className="flex flex-col">
            {versions.map((version, index) => {
              const state = VERSION_STATE[version.state] ?? {
                label: version.state,
                chip: 'neutral' as const,
              };
              const previous = versions[index + 1];
              const showing = open === version.number;
              return (
                <li
                  key={version.id}
                  className="border-border-subtle flex flex-col gap-2 border-t py-3 first:border-t-0 first:pt-0"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-foreground text-sm font-semibold">
                      Sürüm {version.number}
                    </span>
                    <StatusChip kind={state.chip} label={state.label} />
                    {version.approval === 'restricted' ? (
                      <StatusChip kind="neutral" label="Kısıtlama" />
                    ) : null}
                  </div>
                  <p className="text-foreground text-sm">{version.title || '—'}</p>
                  {version.changeNote ? (
                    <p className={`text-secondary-foreground ${TEXT_SECONDARY}`}>
                      Değişiklik notu: {version.changeNote}
                    </p>
                  ) : null}
                  {versionLines(version, people).map((line) => (
                    <p key={line} className={`text-subtle-foreground ${TEXT_SECONDARY}`}>
                      {line}
                    </p>
                  ))}
                  {version.decisionNote ? (
                    <p className={`text-secondary-foreground ${TEXT_SECONDARY}`}>
                      Not: {version.decisionNote}
                    </p>
                  ) : null}
                  <div className="flex flex-wrap gap-1.5">
                    {previous ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className={BUTTON_TEXT}
                        aria-expanded={showing}
                        onClick={() => setOpen(showing ? null : version.number)}
                      >
                        <GitCompare aria-hidden />
                        {showing ? 'Farkı gizle' : `Sürüm ${previous.number} ile farkı`}
                      </Button>
                    ) : null}
                    {restorable && version.state !== 'draft' ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className={BUTTON_TEXT}
                        onClick={() => askRestore(version)}
                      >
                        <RotateCcw aria-hidden />
                        Bu sürümden taslak
                      </Button>
                    ) : null}
                  </div>
                  {showing && previous ? (
                    <NewsDiff
                      newsId={view.id}
                      from={previous.number}
                      to={version.number}
                      surfaceName={surfaceName}
                    />
                  ) : null}
                </li>
              );
            })}
          </ol>
        )}
      </ObjectCard>
      <ObjectCard title="Kayıt">
        {events === null ? (
          <p className={`text-subtle-foreground ${TEXT_SECONDARY}`}>Yükleniyor…</p>
        ) : timeline.length === 0 ? (
          <p className={`text-secondary-foreground ${TEXT_SECONDARY}`}>Kayıt yok.</p>
        ) : (
          <Timeline items={timeline} />
        )}
      </ObjectCard>
      {confirmDialog}
    </div>
  );
}
