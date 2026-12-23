'use client';

import { Button, useToast } from '@skylab-kulubu/skylcn-ui';
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Drawer } from '@/components/chrome/Drawer';
import { Field } from '@/components/chrome/Field';
import { FieldLabel } from '@/components/chrome/FieldLabel';
import { ListItem } from '@/components/chrome/ListItem';
import { ListPanel } from '@/components/chrome/ListPanel';
import { EmptyState } from '@/components/chrome/PageState';
import { SaveButton } from '@/components/chrome/SaveButton';
import { useAuth } from '@/context/AuthContext';
import {
  COMPETITION_STATUS_LABELS,
  competitionsApi,
  type Competition,
} from '@/lib/api/competitions';
import { ProblemError } from '@/lib/api/core';
import { eventsApi, type CoreEvent } from '@/lib/api/events';
import { canManageCompetitors } from '@/lib/auth/groups';
import { useCapabilities } from '@/lib/capabilities-context';
import { coreProblemMessage } from '@/lib/core-problems';
import { formatEventWhenShort, sortEvents } from '@/lib/events-view';
import { listStatus } from '@/lib/list-status';
import { BUTTON_TEXT, TEXT_SECONDARY } from '@/lib/ui/type-scale';
import { useNotify } from '@/lib/ui/use-notify';
import { eventDecision } from '@/lib/use-app-can';

/** Events looked into at a time: core lists the Competitions of one Event per request. */
const PAGE = 24;
const TOGETHER = 6;
/** How long one Event may keep the others waiting, in milliseconds. */
const PATIENCE = 8_000;

const folded = (text: string) => text.trim().toLocaleLowerCase('tr-TR');

/** Why core refused the copy, with the codes the panel can say better. */
function copyProblem(err: unknown): string {
  if (err instanceof ProblemError && err.code === 'competition_conflict') {
    return 'Yarışma kopyalanamadı. Yeniden dene.';
  }
  if (err instanceof ProblemError && err.code === 'event_cancelled') {
    return 'Bu etkinlik iptal edilmiş; yarışma eklenemez.';
  }
  return coreProblemMessage(err, 'Yarışma kopyalanamadı', {
    403: 'Bu yarışmayı kopyalama yetkin yok.',
    // core does not say which of the two
    404: 'Etkinlik ya da kaynak yarışma bulunamadı; arşivlenmiş olabilir.',
  });
}

/**
 * The Events whose Competitions the reader manages, newest first and only those that have any;
 * `more` looks into older ones.
 */
function useSourceEvents(query: string) {
  const capabilities = useCapabilities();
  const { user } = useAuth();
  const [events, setEvents] = useState<CoreEvent[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [found, setFound] = useState<ReadonlyMap<string, Competition[] | 'failed'>>(new Map());
  const [reach, setReach] = useState(PAGE);
  const asked = useRef(new Set<string>());

  const read = useCallback(async () => {
    setError(null);
    try {
      setEvents(await eventsApi.list(undefined, undefined, { drafts: true }));
    } catch (err) {
      setError(coreProblemMessage(err, 'Etkinlikler yüklenemedi'));
    }
  }, []);
  useEffect(() => {
    void read();
  }, [read]);
  useEffect(() => setReach(PAGE), [query]);

  const matches = useMemo(() => {
    const wanted = folded(query);
    return sortEvents(events ?? [], 'newest').filter(
      (event) =>
        folded(event.name).includes(wanted) &&
        eventDecision(
          capabilities,
          event,
          'competition.manage',
          canManageCompetitors(user?.groups ?? [], event.ownerTeam),
        ),
    );
  }, [events, query, capabilities, user]);
  const near = useMemo(() => matches.slice(0, reach), [matches, reach]);

  useEffect(() => {
    // One handful at a time: the answers bring the next one
    if (asked.current.size) return;
    const next = near.filter((event) => !found.has(event.id)).slice(0, TOGETHER);
    if (!next.length) return;
    next.forEach((event) => asked.current.add(event.id));
    void Promise.all(
      next.map(async ({ id }): Promise<[string, Competition[] | 'failed']> => {
        // One that does not answer is left out like one that fails: the rest goes on
        const patience = new AbortController();
        const timer = window.setTimeout(() => patience.abort(), PATIENCE);
        try {
          return [
            id,
            await competitionsApi.listByEvent(id, undefined, { signal: patience.signal }),
          ];
        } catch (err) {
          // Not the reader's after all: nothing to copy there
          const none = err instanceof ProblemError && (err.status === 403 || err.status === 404);
          return [id, none ? [] : 'failed'];
        } finally {
          window.clearTimeout(timer);
        }
      }),
    ).then((answers) => {
      asked.current.clear();
      setFound((known) => new Map([...known, ...answers]));
    });
  }, [near, found]);

  const rows = near.flatMap((event) => {
    const competitions = found.get(event.id);
    return Array.isArray(competitions) && competitions.length ? [{ event, competitions }] : [];
  });
  return {
    rows,
    error,
    loading: !error && (!events || near.some((event) => !found.has(event.id))),
    failed: near.some((event) => found.get(event.id) === 'failed'),
    retry: () => {
      if (error) void read();
      setFound((known) => new Map([...known].filter(([, value]) => value !== 'failed')));
    },
    more: matches.length > reach ? () => setReach((count) => count + PAGE) : null,
  };
}

/** "Yarışma kopyala": an Event, one of its Competitions, and the copy's name when it differs. */
function CompetitionCopyDrawer({
  eventId,
  open,
  onClose,
  idFor,
  onCopied,
  onRefused,
}: {
  eventId: string;
  open: boolean;
  onClose: () => void;
  /**
   * The copy's id for a source and a name: the same one until that copy is made, so a retry
   * lands on it. Another name is another copy: core would answer the first one, name and all.
   */
  idFor: {
    get: (sourceId: string, name: string) => string;
    drop: (sourceId: string, name: string) => void;
  };
  /** `here`: the drawer is still open, so the copy may be shown. */
  onCopied: (copy: Competition, here: boolean) => void;
  /** Reads the Event's Competitions again: the answer may have been lost after core copied. */
  onRefused: () => Promise<unknown>;
}) {
  const { add } = useToast();
  const [query, setQuery] = useState('');
  const sources = useSourceEvents(query);
  const [from, setFrom] = useState<{ event: CoreEvent; competitions: Competition[] } | null>(null);
  const [sourceId, setSourceId] = useState('');
  // null until the reader types: the field shows the source's name
  const [typed, setTyped] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // A second click before the first answer is the same request
  const running = useRef(false);
  // An answer that comes after the drawer was left is said in a toast
  const left = useRef(false);
  useEffect(() => {
    left.current = !open;
    return () => {
      left.current = true;
    };
  }, [open]);
  const step = useRef<HTMLDivElement>(null);
  const group = useId();
  const source = from?.competitions.find((row) => row.id === sourceId) ?? null;
  const name = typed ?? source?.name ?? '';

  function choose(row: { event: CoreEvent; competitions: Competition[] } | null) {
    setFrom(row);
    setSourceId(row?.competitions.length === 1 ? row.competitions[0].id : '');
    setError(null);
  }

  // The control that was pressed is gone with its step: focus goes on in the next one
  const moved = useRef(false);
  useEffect(() => {
    if (!moved.current) {
      moved.current = true;
      return;
    }
    step.current?.querySelector<HTMLElement>('input')?.focus();
  }, [from]);

  async function submit() {
    if (running.current) return;
    if (!source) {
      setError('Yarışma seç.');
      return;
    }
    const named = name.trim() || source.name;
    running.current = true;
    setSaving(true);
    setError(null);
    try {
      const copy = await competitionsApi.copy(eventId, {
        id: idFor.get(source.id, named),
        sourceCompetitionId: source.id,
        ...(named === source.name ? {} : { name: named }),
      });
      idFor.drop(source.id, named);
      const here = !left.current;
      if (here) onClose();
      onCopied(copy, here);
    } catch (err) {
      // That id is another Competition's: the next try takes a new one
      if (err instanceof ProblemError && err.code === 'competition_conflict') {
        idFor.drop(source.id, named);
      }
      const why = copyProblem(err);
      // The list first, then why
      await onRefused();
      if (left.current) {
        add({
          title: `"${named}" kopyalanamadı`,
          description: why,
          type: 'error',
          priority: 'high',
        });
      } else {
        setError(why);
      }
    } finally {
      running.current = false;
      setSaving(false);
    }
  }

  return (
    <Drawer open={open} onClose={onClose} title="Yarışma kopyala" dirty={!saving && typed !== null}>
      <div ref={step}>
        {from ? (
          <form
            className="space-y-4"
            noValidate
            onSubmit={(submitted) => {
              submitted.preventDefault();
              void submit();
            }}
          >
            <div className="flex items-start justify-between gap-3">
              <p className="text-foreground min-w-0 text-sm font-medium break-words">
                {from.event.name}
              </p>
              <Button
                className={`${BUTTON_TEXT} shrink-0`}
                type="button"
                size="sm"
                variant="outline"
                disabled={saving}
                onClick={() => choose(null)}
              >
                Etkinliği değiştir
              </Button>
            </div>
            <fieldset disabled={saving}>
              <legend className="text-secondary-foreground mb-2 text-[13px]/5 font-medium">
                Yarışma
              </legend>
              <div className="border-border-subtle divide-border-subtle divide-y rounded-lg border">
                {from.competitions.map((row) => (
                  <label
                    key={row.id}
                    className="hover:bg-accent flex min-h-11 cursor-pointer items-center gap-3 px-3 py-2"
                  >
                    <input
                      type="radio"
                      name={group}
                      className="accent-skylab-400 size-4 shrink-0"
                      checked={row.id === sourceId}
                      onChange={() => {
                        setSourceId(row.id);
                        setError(null);
                      }}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="text-foreground block text-sm break-words">{row.name}</span>
                      <span className={`text-subtle-foreground block ${TEXT_SECONDARY}`}>
                        {COMPETITION_STATUS_LABELS[row.status]}
                      </span>
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
            <label className="block space-y-1">
              <FieldLabel>Ad</FieldLabel>
              <Field
                value={name}
                maxLength={200}
                placeholder={source?.name}
                disabled={saving}
                onChange={(change) => setTyped(change.target.value)}
              />
            </label>
            {error ? (
              <p role="alert" className="text-destructive text-sm">
                {error}
              </p>
            ) : null}
            <SaveButton disabled={saving}>{saving ? 'Kopyalanıyor…' : 'Kopyala'}</SaveButton>
          </form>
        ) : (
          <div className="space-y-3">
            <Field
              type="search"
              aria-label="Etkinlik ara"
              placeholder="Etkinlik adı"
              value={query}
              onChange={(change) => setQuery(change.target.value)}
            />
            {sources.error ? (
              <EmptyState kind="failed" title={sources.error} onRetry={sources.retry} />
            ) : (
              <>
                <ListPanel
                  status={listStatus({
                    loading: sources.loading && !sources.rows.length,
                    failed: sources.failed,
                    rowCount: sources.rows.length,
                    emptyMessage: 'Yarışması olan etkinlik bulunamadı',
                  })}
                >
                  {sources.rows.map((row) => (
                    <ListItem
                      key={row.event.id}
                      title={row.event.name}
                      subtitle={[
                        row.event.id === eventId ? 'Bu etkinlik' : formatEventWhenShort(row.event),
                        `${row.competitions.length} yarışma`,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                      onSelect={() => choose(row)}
                    />
                  ))}
                </ListPanel>
                {sources.failed ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <p role="alert" className="text-destructive text-sm">
                      Bazı etkinliklere bakılamadı.
                    </p>
                    <Button
                      className={BUTTON_TEXT}
                      size="sm"
                      variant="outline"
                      onClick={sources.retry}
                    >
                      Tekrar dene
                    </Button>
                  </div>
                ) : null}
                {sources.more ? (
                  <div className="flex justify-center">
                    <Button
                      className={BUTTON_TEXT}
                      size="sm"
                      variant="outline"
                      pending={sources.loading}
                      onClick={sources.more}
                    >
                      Daha eski etkinlikler
                    </Button>
                  </div>
                ) : null}
              </>
            )}
          </div>
        )}
      </div>
    </Drawer>
  );
}

/**
 * "Yarışma kopyala…" on the Yarışma tab: `offered` where the reader manages the Event's
 * Competitions and core copies them; `ask` opens the drawer. Render `dialog` once.
 */
export function useCompetitionCopy({
  eventId,
  canManage,
  onCopied,
  onRefused,
}: {
  eventId: string;
  canManage: boolean;
  onCopied: (copy: Competition, here: boolean) => void;
  onRefused: () => Promise<unknown>;
}) {
  const notify = useNotify();
  const capabilities = useCapabilities();
  const [opening, setOpening] = useState(0);
  const [open, setOpen] = useState(false);
  // Kept past the drawer: an answer that was lost may have made the copy
  const [idFor] = useState(() => {
    const ids = new Map<string, string>();
    return {
      get: (sourceId: string, name: string) => {
        const id = ids.get(`${sourceId} ${name}`) ?? crypto.randomUUID();
        ids.set(`${sourceId} ${name}`, id);
        return id;
      },
      drop: (sourceId: string, name: string) => void ids.delete(`${sourceId} ${name}`),
    };
  });

  return {
    // An older core leaves the key out: no copy there
    offered:
      canManage &&
      capabilities.status === 'ready' &&
      capabilities.data.features?.competitionCopy === true,
    ask: () => {
      setOpening((count) => count + 1);
      setOpen(true);
    },
    dialog: opening ? (
      <CompetitionCopyDrawer
        // Fresh fields and a list read anew each time it opens
        key={opening}
        eventId={eventId}
        open={open}
        onClose={() => setOpen(false)}
        idFor={idFor}
        onRefused={onRefused}
        onCopied={(copy, here) => {
          notify.success(`"${copy.name}" taslak olarak eklendi`);
          onCopied(copy, here);
        }}
      />
    ) : null,
  };
}
