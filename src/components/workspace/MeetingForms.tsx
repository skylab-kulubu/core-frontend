'use client';

import { cn } from '@skylab-kulubu/skylcn-ui';
import { useState, type InputHTMLAttributes } from 'react';
import { Drawer } from '@/components/chrome/Drawer';
import { Field } from '@/components/chrome/Field';
import { FieldLabel } from '@/components/chrome/FieldLabel';
import { SaveButton } from '@/components/chrome/SaveButton';
import { Select } from '@/components/chrome/Select';
import { Switch } from '@/components/chrome/Switch';
import { TextArea } from '@/components/chrome/TextArea';
import { DatePicker } from '@/components/forms/DatePicker';
import {
  workspacesApi,
  type Meeting,
  type MeetingSeries,
  type WorkspaceSummary,
} from '@/lib/api/workspaces';
import {
  WEEKDAYS,
  istanbulLocalToIso,
  isoToIstanbulLocal,
  meetingProblemMessage,
  workspaceTeamName,
} from '@/lib/team-workspace';
import { useNotify } from '@/lib/ui/use-notify';
import { useDirtySince } from '@/lib/ui/use-unsaved-changes';
import { TEXT_SECONDARY } from '@/lib/ui/type-scale';

const CHECKBOX = 'accent-skylab-400 size-3.5 shrink-0';

/**
 * Whom a meeting or a series is for: the whole Team (its Leaders only) or the Sub-teams the
 * reader manages. `[]` is the whole Team.
 */
export function ScopePicker({
  summary,
  value,
  onChange,
}: {
  summary: WorkspaceSummary;
  value: readonly string[];
  onChange: (scope: string[]) => void;
}) {
  const subs = summary.subTeams.filter((team) => team.canManage);
  const whole = value.length === 0;
  return (
    <fieldset className="space-y-2">
      <legend>
        <FieldLabel>Kimler için</FieldLabel>
      </legend>
      {summary.can.manage ? (
        <label className={cn('flex items-center gap-2', TEXT_SECONDARY)}>
          <input
            type="checkbox"
            className={CHECKBOX}
            checked={whole}
            onChange={() => onChange(whole && subs[0] ? [subs[0].id] : [])}
          />
          Bütün ekip
        </label>
      ) : null}
      {subs.map((team) => (
        <label key={team.id} className={cn('flex items-center gap-2', TEXT_SECONDARY)}>
          <input
            type="checkbox"
            className={CHECKBOX}
            checked={value.includes(team.id)}
            onChange={(event) =>
              onChange(
                event.target.checked ? [...value, team.id] : value.filter((id) => id !== team.id),
              )
            }
          />
          {workspaceTeamName(team)}
        </label>
      ))}
    </fieldset>
  );
}

export function initialScope(summary: WorkspaceSummary, scope?: readonly string[]): string[] {
  if (scope) return scope.filter((id) => id !== summary.team.id);
  if (summary.can.manage) return [];
  const first = summary.subTeams.find((team) => team.canManage);
  return first ? [first.id] : [];
}

function TextField({
  label,
  value,
  onChange,
  ...props
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
} & Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'>) {
  return (
    <label className="block space-y-1">
      <FieldLabel>{label}</FieldLabel>
      <Field value={value} onChange={(event) => onChange(event.target.value)} {...props} />
    </label>
  );
}

function Problem({ text }: { text: string | null }) {
  return text ? (
    <p role="alert" className="text-destructive text-sm">
      {text}
    </p>
  ) : null;
}

type MeetingForm = {
  title: string;
  startsLocal: string;
  duration: string;
  location: string;
  onlineUrl: string;
  agenda: string;
  leadersIncluded: boolean;
  scope: string[];
};

function meetingForm(summary: WorkspaceSummary, meeting?: Meeting | null): MeetingForm {
  return {
    title: meeting?.title ?? '',
    startsLocal: meeting ? isoToIstanbulLocal(meeting.startsAt) : '',
    duration: String(meeting?.durationMinutes ?? 60),
    location: meeting?.location ?? '',
    onlineUrl: meeting?.onlineUrl ?? '',
    agenda: meeting?.agenda ?? '',
    leadersIncluded: meeting?.leadersIncluded ?? true,
    scope: initialScope(summary, meeting?.scope),
  };
}

/**
 * One meeting, new or changed (core POST …/meetings, PATCH …/meetings/{id}). Moving a
 * scheduled meeting of a series is how one date is put off: it leaves the series then.
 * Its time, scope and Leaders only while it is scheduled (core).
 */
export function MeetingDrawer({
  open,
  onClose,
  summary,
  meeting,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  summary: WorkspaceSummary;
  /** The meeting to change; none for a new one. */
  meeting?: Meeting | null;
  onSaved: (meeting: Meeting) => void;
}) {
  const [form, setForm] = useState<MeetingForm>(() => meetingForm(summary, meeting));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const dirty = useDirtySince(open, form);
  const notify = useNotify();
  const scheduled = !meeting || meeting.status === 'scheduled';

  // Each opening starts from the meeting as it is then (a read meanwhile does not reset typing)
  const [shownOpen, setShownOpen] = useState(open);
  if (open !== shownOpen) {
    setShownOpen(open);
    if (open) {
      setForm(meetingForm(summary, meeting));
      setError(null);
    }
  }

  async function save() {
    const startsAt = istanbulLocalToIso(form.startsLocal);
    const durationMinutes = Number(form.duration);
    if (scheduled && !startsAt) {
      setError('Gün ve saati yaz.');
      return;
    }
    if (
      scheduled &&
      (!Number.isInteger(durationMinutes) || durationMinutes < 5 || durationMinutes > 720)
    ) {
      setError('Süre 5 ile 720 dakika arasında olmalı.');
      return;
    }
    const body = {
      title: form.title.trim(),
      location: form.location.trim(),
      onlineUrl: form.onlineUrl.trim(),
      agenda: form.agenda,
      ...(scheduled
        ? {
            startsAt,
            durationMinutes,
            leadersIncluded: form.leadersIncluded,
            scope: form.scope,
          }
        : {}),
    };
    setSaving(true);
    setError(null);
    try {
      const saved = meeting
        ? await workspacesApi.updateMeeting(summary.team.id, meeting.id, body)
        : await workspacesApi.createMeeting(summary.team.id, body);
      notify.success(meeting ? 'Toplantı kaydedildi' : 'Toplantı eklendi');
      onSaved(saved);
    } catch (cause) {
      setError(meetingProblemMessage(cause, 'Kaydedilemedi'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={meeting ? 'Toplantıyı düzenle' : 'Toplantı ekle'}
      dirty={dirty}
    >
      <form
        className="space-y-3"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <TextField
          label="Başlık"
          value={form.title}
          onChange={(title) => setForm({ ...form, title })}
          maxLength={120}
          required
        />
        {scheduled ? (
          <>
            <DatePicker
              label="Gün ve saat"
              value={form.startsLocal}
              onChange={(startsLocal) => setForm({ ...form, startsLocal })}
            />
            <TextField
              label="Süre (dakika)"
              type="number"
              min={5}
              max={720}
              value={form.duration}
              onChange={(duration) => setForm({ ...form, duration })}
            />
          </>
        ) : null}
        <TextField
          label="Yer"
          value={form.location}
          onChange={(location) => setForm({ ...form, location })}
          maxLength={200}
          placeholder="B-201"
        />
        <TextField
          label="Çevrim içi bağlantı"
          type="url"
          value={form.onlineUrl}
          onChange={(onlineUrl) => setForm({ ...form, onlineUrl })}
          maxLength={500}
          placeholder="https://"
        />
        <label className="block space-y-1">
          <FieldLabel>Gündem</FieldLabel>
          <TextArea
            rows={4}
            maxLength={10_000}
            value={form.agenda}
            onChange={(event) => setForm({ ...form, agenda: event.target.value })}
          />
        </label>
        {scheduled ? (
          <>
            <ScopePicker
              summary={summary}
              value={form.scope}
              onChange={(scope) => setForm({ ...form, scope })}
            />
            <Switch
              checked={form.leadersIncluded}
              onChange={(leadersIncluded) => setForm({ ...form, leadersIncluded })}
              label="Liderler de yoklamada"
            />
          </>
        ) : null}
        <Problem text={error} />
        <SaveButton pending={saving}>Kaydet</SaveButton>
      </form>
    </Drawer>
  );
}

type SeriesForm = {
  title: string;
  weekday: string;
  startTime: string;
  duration: string;
  location: string;
  onlineUrl: string;
  startsOn: string;
  endsOn: string;
  leadersIncluded: boolean;
  scope: string[];
};

function seriesForm(summary: WorkspaceSummary, series?: MeetingSeries | null): SeriesForm {
  return {
    title: series?.title ?? 'Haftalık toplantı',
    weekday: String(series?.weekday ?? 2),
    startTime: series?.startTime ?? '18:00',
    duration: String(series?.durationMinutes ?? 90),
    location: series?.location ?? '',
    onlineUrl: series?.onlineUrl ?? '',
    startsOn: series?.startsOn ?? '',
    endsOn: series?.endsOn ?? '',
    leadersIncluded: series?.leadersIncluded ?? true,
    scope: initialScope(summary, series?.scope),
  };
}

/**
 * A weekly series (core POST/PATCH …/meeting-series): the day, the time and the length in
 * Istanbul; core makes its meetings eight weeks ahead. A change reaches only the meetings to
 * come that nobody changed on their own.
 */
export function SeriesDrawer({
  open,
  onClose,
  summary,
  series,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  summary: WorkspaceSummary;
  series?: MeetingSeries | null;
  onSaved: (series: MeetingSeries) => void;
}) {
  const [form, setForm] = useState<SeriesForm>(() => seriesForm(summary, series));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const dirty = useDirtySince(open, form);
  const notify = useNotify();

  const [shownOpen, setShownOpen] = useState(open);
  if (open !== shownOpen) {
    setShownOpen(open);
    if (open) {
      setForm(seriesForm(summary, series));
      setError(null);
    }
  }

  async function save() {
    const durationMinutes = Number(form.duration);
    if (!Number.isInteger(durationMinutes) || durationMinutes < 5 || durationMinutes > 720) {
      setError('Süre 5 ile 720 dakika arasında olmalı.');
      return;
    }
    if (!/^\d{2}:\d{2}$/.test(form.startTime)) {
      setError('Saati 18:00 gibi yaz.');
      return;
    }
    const body = {
      title: form.title.trim(),
      weekday: Number(form.weekday),
      startTime: form.startTime,
      durationMinutes,
      location: form.location.trim(),
      onlineUrl: form.onlineUrl.trim(),
      leadersIncluded: form.leadersIncluded,
      scope: form.scope,
      ...(form.startsOn ? { startsOn: form.startsOn } : {}),
      // A change sends "" to clear the end; a new series leaves it out (the Season's end)
      ...(form.endsOn ? { endsOn: form.endsOn } : series?.endsOn ? { endsOn: '' } : {}),
    };
    setSaving(true);
    setError(null);
    try {
      const saved = series
        ? await workspacesApi.updateSeries(summary.team.id, series.id, body)
        : await workspacesApi.createSeries(summary.team.id, body);
      notify.success(series ? 'Seri kaydedildi' : 'Seri eklendi');
      onSaved(saved);
    } catch (cause) {
      setError(meetingProblemMessage(cause, 'Kaydedilemedi'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={series ? 'Seriyi düzenle' : 'Seri ekle'}
      dirty={dirty}
    >
      <form
        className="space-y-3"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <TextField
          label="Başlık"
          value={form.title}
          onChange={(title) => setForm({ ...form, title })}
          maxLength={120}
          required
        />
        <div className="grid grid-cols-2 gap-3">
          <label className="block space-y-1">
            <FieldLabel>Gün</FieldLabel>
            <Select
              value={form.weekday}
              onChange={(event) => setForm({ ...form, weekday: event.target.value })}
            >
              {WEEKDAYS.map((day, index) => (
                <option key={day} value={index + 1}>
                  {day}
                </option>
              ))}
            </Select>
          </label>
          <TextField
            label="Saat"
            type="time"
            value={form.startTime}
            onChange={(startTime) => setForm({ ...form, startTime })}
            required
          />
        </div>
        <TextField
          label="Süre (dakika)"
          type="number"
          min={5}
          max={720}
          value={form.duration}
          onChange={(duration) => setForm({ ...form, duration })}
        />
        <TextField
          label="Yer"
          value={form.location}
          onChange={(location) => setForm({ ...form, location })}
          maxLength={200}
          placeholder="B-201"
        />
        <TextField
          label="Çevrim içi bağlantı"
          type="url"
          value={form.onlineUrl}
          onChange={(onlineUrl) => setForm({ ...form, onlineUrl })}
          maxLength={500}
          placeholder="https://"
        />
        <DatePicker
          mode="date"
          label="Başlangıç günü"
          value={form.startsOn}
          onChange={(startsOn) => setForm({ ...form, startsOn })}
        />
        <DatePicker
          mode="date"
          label="Bitiş günü"
          value={form.endsOn}
          onChange={(endsOn) => setForm({ ...form, endsOn })}
        />
        <p className={cn('text-subtle-foreground', TEXT_SECONDARY)}>
          Başlangıç boşsa bugün, bitiş boşsa dönemin son günü. Toplantılar sekiz hafta ileriye
          açılır.
        </p>
        <ScopePicker
          summary={summary}
          value={form.scope}
          onChange={(scope) => setForm({ ...form, scope })}
        />
        <Switch
          checked={form.leadersIncluded}
          onChange={(leadersIncluded) => setForm({ ...form, leadersIncluded })}
          label="Liderler de yoklamada"
        />
        <Problem text={error} />
        <SaveButton pending={saving}>Kaydet</SaveButton>
      </form>
    </Drawer>
  );
}
