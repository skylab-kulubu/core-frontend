'use client';

import { cn } from '@skylab-kulubu/skylcn-ui';
import Link from 'next/link';
import { useRef, useState } from 'react';
import { Drawer } from '@/components/chrome/Drawer';
import { Field } from '@/components/chrome/Field';
import { FieldLabel } from '@/components/chrome/FieldLabel';
import { SaveButton } from '@/components/chrome/SaveButton';
import { Select } from '@/components/chrome/Select';
import { TextArea } from '@/components/chrome/TextArea';
import { DatePicker } from '@/components/forms/DatePicker';
import type { PersonOption } from '@/components/workspace/MinutesEditor';
import { workspacesApi, type ActionItem } from '@/lib/api/workspaces';
import { minutesProblemMessage, requestKeys } from '@/lib/team-minutes';
import { TASK_DESCRIPTION_MAX, TASK_TITLE_MAX, taskHref } from '@/lib/team-tasks';
import { istanbulLocalToIso, lineName, shortWhen } from '@/lib/team-workspace';
import { useNotify } from '@/lib/ui/use-notify';
import { useDirtySince } from '@/lib/ui/use-unsaved-changes';
import { TEXT_SECONDARY } from '@/lib/ui/type-scale';

/** The tasks made from the minutes: what, who and until when. */
export function ActionItems({
  teamId,
  items,
  now,
  opens,
}: {
  teamId: string;
  items: readonly ActionItem[];
  now: Date;
  /** Whether the reader may open the item's task. */
  opens: (item: ActionItem) => boolean;
}) {
  if (!items.length) {
    return <p className={cn('text-muted-foreground', TEXT_SECONDARY)}>Aksiyon maddesi yok.</p>;
  }
  return (
    <ul className="divide-border-subtle flex flex-col divide-y">
      {items.map((item) => (
        <li key={item.taskId} className="min-w-0 space-y-0.5 py-2.5 first:pt-0 last:pb-0">
          {opens(item) ? (
            <Link
              href={taskHref(teamId, item.taskId)}
              className="text-foreground-strong font-medium break-words hover:underline"
            >
              {item.title}
            </Link>
          ) : (
            <p className="text-foreground-strong font-medium break-words">{item.title}</p>
          )}
          <p className={cn('text-muted-foreground', TEXT_SECONDARY)}>
            {lineName(item.assignee)} · son tarih {shortWhen(item.dueAt, now)}
            {item.archived ? ' · arşivde' : ''}
          </p>
        </li>
      ))}
    </ul>
  );
}

const EMPTY = { title: '', userId: '', dueLocal: '', description: '' };

/**
 * An action item, made a published task for one person at once (core POST …/action-items). The
 * request's key is kept while the drawer is closed: the same item sent again after a lost answer
 * is the same task.
 */
export function ActionItemDrawer({
  open,
  onClose,
  teamId,
  meetingId,
  people,
  onAdded,
}: {
  open: boolean;
  onClose: () => void;
  teamId: string;
  meetingId: string;
  /** The people of the meeting's scope. */
  people: readonly PersonOption[];
  onAdded: () => void;
}) {
  const [form, setForm] = useState(EMPTY);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const keys = useRef<ReturnType<typeof requestKeys> | null>(null);
  keys.current ??= requestKeys();
  const dirty = useDirtySince(open, form);
  const notify = useNotify();

  const [shownOpen, setShownOpen] = useState(open);
  if (open !== shownOpen) {
    setShownOpen(open);
    if (open) {
      setForm(EMPTY);
      setError(null);
    }
  }

  const set = (change: Partial<typeof EMPTY>) => setForm({ ...form, ...change });

  async function save() {
    const title = form.title.trim();
    const dueAt = istanbulLocalToIso(form.dueLocal);
    if (!title) return setError('Ne yapılacağını yaz.');
    if (!form.userId) return setError('Kişi seç.');
    if (!dueAt) return setError('Son tarih gir.');
    if (new Date(dueAt).getTime() <= Date.now()) {
      return setError('Son tarih geçmiş. İleri bir tarih seç.');
    }
    const description = form.description.trim();
    const body = { title, userId: form.userId, dueAt, ...(description ? { description } : {}) };
    setSaving(true);
    setError(null);
    try {
      await workspacesApi.addActionItem(
        teamId,
        meetingId,
        body,
        keys.current?.keyFor(body) as string,
      );
      keys.current?.settle();
      notify.success('Görev verildi');
      onAdded();
    } catch (cause) {
      keys.current?.settle(cause);
      setError(minutesProblemMessage(cause, 'Görev verilemedi'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Drawer open={open} onClose={onClose} title="Aksiyon maddesi ekle" dirty={dirty}>
      <form
        className="space-y-3"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <label className="block space-y-1">
          <FieldLabel>Yapılacak iş</FieldLabel>
          <Field
            value={form.title}
            onChange={(event) => set({ title: event.target.value })}
            maxLength={TASK_TITLE_MAX}
            required
          />
        </label>
        <label className="block space-y-1">
          <FieldLabel>Kişi</FieldLabel>
          <Select
            value={form.userId}
            onChange={(event) => set({ userId: event.target.value })}
            required
          >
            <option value="">Seç</option>
            {people.map((person) => (
              <option key={person.id} value={person.id}>
                {person.name}
              </option>
            ))}
          </Select>
        </label>
        <DatePicker
          label="Son tarih"
          value={form.dueLocal}
          onChange={(dueLocal) => set({ dueLocal })}
        />
        <label className="block space-y-1">
          <FieldLabel>Açıklama (isteğe bağlı)</FieldLabel>
          <TextArea
            rows={4}
            maxLength={TASK_DESCRIPTION_MAX}
            value={form.description}
            onChange={(event) => set({ description: event.target.value })}
          />
        </label>
        {people.length ? null : (
          <p className={cn('text-subtle-foreground', TEXT_SECONDARY)}>
            Ekibin üye listesi okunamadı; kişi seçilemiyor.
          </p>
        )}
        {error ? (
          <p role="alert" className="text-destructive text-sm">
            {error}
          </p>
        ) : null}
        <SaveButton pending={saving}>Göreve çevir</SaveButton>
      </form>
    </Drawer>
  );
}
