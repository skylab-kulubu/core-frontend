'use client';

import { Button, Radio, RadioGroup, cn } from '@skylab-kulubu/skylcn-ui';
import { TriangleAlert } from 'lucide-react';
import { useCallback, useEffect, useId, useState } from 'react';
import { Drawer } from '@/components/chrome/Drawer';
import { FieldLabel } from '@/components/chrome/FieldLabel';
import { ObjectCard } from '@/components/chrome/object-page/ObjectPage';
import { SaveButton } from '@/components/chrome/SaveButton';
import { StatusChip } from '@/components/chrome/StatusChip';
import { TextArea } from '@/components/chrome/TextArea';
import {
  STATUS_NOTE_MAX,
  teamStatusApi,
  type StatusUpdate,
  type TeamAlert,
  type TeamStatus,
} from '@/lib/api/club-overview';
import { ProblemError } from '@/lib/api/core';
import { TEAM_STATUSES, alertText, daysAgo, statusAuthor, statusFacts } from '@/lib/club-overview';
import { coreProblemMessage } from '@/lib/core-problems';
import { BUTTON_TEXT, TEXT_SECONDARY } from '@/lib/ui/type-scale';
import { useDirtySince } from '@/lib/ui/use-unsaved-changes';
import { useNotify } from '@/lib/ui/use-notify';

function Update({ update }: { update: StatusUpdate }) {
  const facts = statusFacts(update);
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <p
        className={cn('text-muted-foreground flex flex-wrap items-center gap-x-2', TEXT_SECONDARY)}
      >
        <StatusChip kind={facts.chip} label={facts.label} />
        {statusAuthor(update)} · {daysAgo(update.writtenAt, new Date())}
      </p>
      {update.note ? (
        <p className="text-secondary-foreground text-sm break-words whitespace-pre-line">
          {update.note}
        </p>
      ) : null}
    </div>
  );
}

/**
 * How the Team stands in its Leader's own words: the last status, the ones before it, and what
 * core counts against the Team now. Whoever manages the whole Team writes the next one.
 */
export function TeamStatusCard({
  teamId,
  canWrite,
  alerts,
}: {
  teamId: string;
  canWrite: boolean;
  alerts: readonly TeamAlert[];
}) {
  // null until read
  const [updates, setUpdates] = useState<StatusUpdate[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [missing, setMissing] = useState(false);
  const [history, setHistory] = useState(false);
  const [writing, setWriting] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      setUpdates(await teamStatusApi.list(teamId));
    } catch (cause) {
      // An older core has no statuses: no card, as before them
      if (cause instanceof ProblemError && cause.status === 404) setMissing(true);
      else setError(coreProblemMessage(cause, 'Ekip durumu yüklenemedi'));
    }
  }, [teamId]);

  useEffect(() => void load(), [load]);

  if (missing) return null;
  const [last, ...before] = updates ?? [];
  // The card itself says a status was never written, or how old the last one is
  const warnings = alerts.filter((alert) => alert.code !== 'no_status');

  return (
    <ObjectCard
      title="Ekip durumu"
      action={
        canWrite && updates ? (
          <Button
            size="sm"
            variant="outline"
            className={BUTTON_TEXT}
            onClick={() => setWriting(true)}
          >
            Durumu güncelle
          </Button>
        ) : undefined
      }
    >
      {error ? (
        <p role="alert" className={cn('text-destructive', TEXT_SECONDARY)}>
          {error}{' '}
          <button type="button" className="underline" onClick={() => void load()}>
            Tekrar dene
          </button>
        </p>
      ) : !updates ? (
        <p role="status" className={cn('text-subtle-foreground', TEXT_SECONDARY)}>
          Yükleniyor…
        </p>
      ) : last ? (
        <Update update={last} />
      ) : (
        <p className={cn('text-subtle-foreground', TEXT_SECONDARY)}>Durum yazılmadı.</p>
      )}
      {warnings.length ? (
        <ul
          aria-label="Uyarılar"
          className={cn('text-warning flex flex-wrap gap-x-4 gap-y-1', TEXT_SECONDARY)}
        >
          {warnings.map((alert) => (
            <li key={alert.code} className="flex items-center gap-1.5">
              <TriangleAlert className="size-3.5 shrink-0" aria-hidden />
              {alertText(alert)}
            </li>
          ))}
        </ul>
      ) : null}
      {before.length ? (
        <div className="flex flex-col gap-3">
          <button
            type="button"
            aria-expanded={history}
            onClick={() => setHistory((value) => !value)}
            className={cn(
              'text-skylab-300 hover:text-foreground focus-visible:ring-ring self-start rounded-sm outline-hidden focus-visible:ring-2',
              TEXT_SECONDARY,
            )}
          >
            {history ? 'Öncekileri gizle' : `Önceki durumlar (${before.length})`}
          </button>
          {history ? (
            <ul className="border-border-subtle flex max-h-72 flex-col gap-3 overflow-y-auto border-l pl-3">
              {before.map((update) => (
                <li key={update.id}>
                  <Update update={update} />
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
      {canWrite ? (
        <StatusDrawer
          open={writing}
          teamId={teamId}
          onClose={() => setWriting(false)}
          onSaved={(update) => {
            setUpdates((rows) => [update, ...(rows ?? [])]);
            setWriting(false);
          }}
        />
      ) : null}
    </ObjectCard>
  );
}

const EMPTY: { status: TeamStatus | ''; note: string } = { status: '', note: '' };

function StatusDrawer({
  open,
  teamId,
  onClose,
  onSaved,
}: {
  open: boolean;
  teamId: string;
  onClose: () => void;
  onSaved: (update: StatusUpdate) => void;
}) {
  const [form, setForm] = useState(EMPTY);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const hintId = useId();
  const dirty = useDirtySince(open, form);
  const notify = useNotify();

  // Each opening starts empty
  const [shownOpen, setShownOpen] = useState(open);
  if (open !== shownOpen) {
    setShownOpen(open);
    if (open) {
      setForm(EMPTY);
      setError(null);
    }
  }

  async function save() {
    if (!form.status) {
      setError('Durumu seç.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const saved = await teamStatusApi.write(teamId, {
        status: form.status,
        note: form.note.trim(),
      });
      notify.success('Durum güncellendi');
      onSaved(saved);
    } catch (cause) {
      setError(
        coreProblemMessage(cause, 'Kaydedilemedi', {
          403: 'Bu ekibin durumunu yazmaya yetkin yok.',
        }),
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <Drawer open={open} onClose={onClose} title="Durumu güncelle" dirty={dirty}>
      <form
        className="space-y-3"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <RadioGroup
          aria-label="Durum"
          value={form.status}
          onValueChange={(status) => setForm({ ...form, status: status as TeamStatus })}
        >
          {TEAM_STATUSES.map((status) => (
            <Radio key={status} value={status} label={statusFacts({ status }).label} />
          ))}
        </RadioGroup>
        <div className="space-y-1">
          <label className="block space-y-1">
            <FieldLabel>Not</FieldLabel>
            <TextArea
              rows={5}
              aria-describedby={hintId}
              maxLength={STATUS_NOTE_MAX}
              value={form.note}
              onChange={(event) => setForm({ ...form, note: event.target.value })}
            />
          </label>
          <p id={hintId} className={cn('text-subtle-foreground', TEXT_SECONDARY)}>
            YK ve DK da görür, sonradan silinmez. Kişi adı ya da sağlık bilgisi yazma.
          </p>
        </div>
        {error ? (
          <p role="alert" className="text-destructive text-sm">
            {error}
          </p>
        ) : null}
        <SaveButton pending={saving}>Kaydet</SaveButton>
      </form>
    </Drawer>
  );
}
