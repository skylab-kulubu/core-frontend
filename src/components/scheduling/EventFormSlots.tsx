'use client';

import { useEffect, useMemo, useState, type MouseEvent } from 'react';
import { X } from 'lucide-react';
import { ActionButton } from '@/components/chrome/ActionButton';
import { Field } from '@/components/chrome/Field';
import { FieldLabel } from '@/components/chrome/FieldLabel';
import { SaveButton } from '@/components/chrome/SaveButton';
import { Switch } from '@/components/chrome/Switch';
import { ProblemError } from '@/lib/api/core';
import { coreProblemMessage, isFormInUse, type FormInUse } from '@/lib/core-problems';
import { readFormGate, setFormGate, type FormGate } from '@/lib/api/skyforms';
import { publicShortUrl, urlsApi } from '@/lib/api/urls';
import { editorReturnTo, eventIdForForms } from '@/lib/event-draft';
import {
  APPLY_SLOT_KEY,
  isFeedbackSlotKey,
  extraFormSlot,
  formsAdminOrigin,
  humanFormAlias,
  skyformsCreateHref,
  skyformsEditHref,
  skyformsFormId,
  shortAliasFromSlug,
  slotExtra,
  slugYearAlias,
  aliasYear,
  eventFormTitle,
  createSlotAlias,
  skyformsPublicUrl,
  type EventFormMode,
  type EventFormSlot,
} from '@/lib/event-forms';
import { FormMappingPanel } from './FormMappingPanel';
import { SkyformsFormPicker } from './SkyformsFormPicker';
import { startFormTrip } from './use-form-return';

type EventFormSlotsProps = {
  slots: EventFormSlot[];
  eventName: string;
  ownerTeam?: string;
  startLocal: string;
  reservedEventId?: string;
  returnTo?: string;
  onLeaveToSkyforms?: () => void;
  onChange: (slots: EventFormSlot[]) => void;
  /** Off: the slots are fixed, no "Form ekle". */
  addable?: boolean;
  /** After Skyforms opened or closed a slot's form. */
  onGateChange?: (slot: EventFormSlot, gate: FormGate) => void | Promise<void>;
  /** The form the last save was refused for (`409 form_in_use`): its slot says where it is. */
  inUse?: FormInUse | null;
  /** Who may edit the Event or add attendees: the mapping offers to send its respondents Tickets. */
  canSendTickets?: boolean;
  /** Who may edit the Event: the mapping offers to gather the form's answers again. */
  canCollect?: boolean;
};

export function EventFormSlots({
  slots,
  eventName,
  ownerTeam = '',
  startLocal,
  reservedEventId,
  returnTo,
  onLeaveToSkyforms,
  onChange,
  addable = true,
  onGateChange,
  inUse,
  canSendTickets = false,
  canCollect = canSendTickets,
}: EventFormSlotsProps) {
  const [customLabel, setCustomLabel] = useState('');
  const [pendingKey, setPendingKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [gates, setGates] = useState<Record<string, FormGate | 'loading'>>({});
  const year = aliasYear(startLocal);
  const origin = formsAdminOrigin();
  const formIdKey = slots
    .map((slot) => `${slot.key}:${skyformsFormId(slot.url, origin) ?? ''}`)
    .join('|');
  const formIds = useMemo(
    () =>
      formIdKey
        .split('|')
        .map((row) => {
          const [key, id] = row.split(':');
          return { key, id };
        })
        .filter((row) => row.key && row.id),
    [formIdKey],
  );

  useEffect(() => {
    let cancelled = false;
    const ids = formIds;
    if (!ids.length) {
      setGates({});
      return;
    }
    setGates((prev) => {
      const next = { ...prev };
      for (const row of ids) {
        if (!next[row.key]) next[row.key] = 'loading';
      }
      return next;
    });
    void Promise.all(
      ids.map(async (row) => {
        try {
          const gate = await readFormGate(row.id as string);
          return [row.key, gate] as const;
        } catch {
          return [row.key, 'missing'] as const;
        }
      }),
    ).then((rows) => {
      if (cancelled) return;
      setGates(Object.fromEntries(rows));
    });
    return () => {
      cancelled = true;
    };
  }, [formIds]);

  const bounceFor = (slot: EventFormSlot) => {
    const href = typeof window !== 'undefined' ? window.location.href : returnTo || '';
    const extra = slotExtra(slot);
    const title = eventFormTitle(ownerTeam, eventName, year, extra);
    const returnHref = href ? editorReturnTo(href, slot.key) : '';
    const formId = skyformsFormId(slot.url, origin);
    if (formId) return skyformsEditHref(origin, formId, returnHref);
    return skyformsCreateHref(origin, returnHref, {
      title,
      ownerTeam,
      eventId: eventIdForForms(href, reservedEventId),
    });
  };

  /** Skyforms' new form filled from the slot's form (`fromForm`, as the copy does). */
  const newFormFrom = (slot: EventFormSlot, fromForm: string) => {
    const href = typeof window !== 'undefined' ? window.location.href : returnTo || '';
    return skyformsCreateHref(origin, href ? editorReturnTo(href, slot.key) : '', {
      title: eventFormTitle(ownerTeam, eventName, year, slotExtra(slot)),
      ownerTeam,
      eventId: eventIdForForms(href, reservedEventId),
      fromForm,
    });
  };

  function leaveToSkyforms(slot: EventFormSlot, click: MouseEvent) {
    startFormTrip(slot.key, click);
    onLeaveToSkyforms?.();
  }

  function patchSlot(key: string, partial: Partial<EventFormSlot>) {
    onChange(slots.map((slot) => (slot.key === key ? { ...slot, ...partial } : slot)));
  }

  function addSlot(label: string) {
    const trimmed = label.trim();
    if (!trimmed) return;
    onChange([...slots, extraFormSlot(trimmed)]);
  }

  async function createShort(slot: EventFormSlot) {
    const url = slot.url.trim();
    if (!url) return;
    const extra = slotExtra(slot);
    const alias = shortAliasFromSlug(
      slot.alias.trim() ||
        humanFormAlias(ownerTeam, eventName, year, extra) ||
        slugYearAlias(eventName, year, extra),
    );
    setPendingKey(slot.key);
    setError(null);
    setNote(null);
    try {
      if (slot.urlId) {
        const row = await urlsApi.update(slot.urlId, { url, alias });
        patchSlot(slot.key, { alias: row.alias, urlId: row.id });
      } else {
        const row = await createSlotAlias((body) => urlsApi.create(body), slot, url, alias, year);
        patchSlot(slot.key, { alias: row.alias, urlId: row.id });
      }
    } catch (err) {
      const saved = slot.saved?.url === url && slot.saved.alias === alias;
      if (saved && err instanceof ProblemError && err.status === 409) {
        setNote(`Bu etkinliğin kısa linki zaten var: ${publicShortUrl(alias)}`);
        return;
      }
      setError(coreProblemMessage(err, 'Kısa link oluşturulamadı'));
      if (!slot.alias.trim()) patchSlot(slot.key, { alias });
    } finally {
      setPendingKey(null);
    }
  }

  async function toggleGate(slot: EventFormSlot, open: boolean) {
    const formId = skyformsFormId(slot.url, origin);
    if (!formId) return;
    setGates((prev) => ({ ...prev, [slot.key]: 'loading' }));
    setError(null);
    let next: FormGate;
    try {
      next = await setFormGate(formId, open);
      setGates((prev) => ({ ...prev, [slot.key]: next }));
    } catch (err) {
      setError(coreProblemMessage(err, 'Form durumu güncellenemedi'));
      try {
        const current = await readFormGate(formId);
        setGates((prev) => ({ ...prev, [slot.key]: current }));
      } catch {
        setGates((prev) => ({ ...prev, [slot.key]: 'missing' }));
      }
      return;
    }
    try {
      await onGateChange?.(slot, next);
    } catch (err) {
      setError(coreProblemMessage(err, 'Form kapandı, ama bekleyen hatırlatmalar iptal edilemedi'));
    }
  }

  const addressField = (slot: EventFormSlot) => (
    <label className="block space-y-1">
      <FieldLabel>Form adresi</FieldLabel>
      <Field
        type="url"
        value={slot.url}
        placeholder={slot.mode === 'skyforms' ? 'Form adresi' : 'https://'}
        onChange={(e) => patchSlot(slot.key, { url: e.target.value })}
        onBlur={() => {
          if (slot.url.trim() && !slot.alias.trim() && !slot.urlId) {
            void createShort({
              ...slot,
              alias: humanFormAlias(ownerTeam, eventName, aliasYear(startLocal), slotExtra(slot)),
            });
          }
        }}
      />
    </label>
  );

  return (
    <div className="space-y-4">
      {slots.map((slot) => (
        <div key={slot.key} className="border-border bg-card space-y-2 rounded-md border p-3">
          <div className="flex items-center justify-between gap-2">
            {slot.key === APPLY_SLOT_KEY ? (
              <div className="space-y-1">
                <FieldLabel>{slot.label}</FieldLabel>
                <p className="text-subtle-foreground text-[13px]/5">Hesabı olmayanlar için.</p>
              </div>
            ) : isFeedbackSlotKey(slot.key) ? (
              <div className="space-y-1">
                <FieldLabel>{slot.label}</FieldLabel>
                <p className="text-subtle-foreground text-[13px]/5">Yanıtlar kayıt açmaz.</p>
              </div>
            ) : (
              <Field
                value={slot.label}
                onChange={(e) => patchSlot(slot.key, { label: e.target.value })}
                placeholder="Form adı"
              />
            )}
            {slot.key !== APPLY_SLOT_KEY && !isFeedbackSlotKey(slot.key) ? (
              <ActionButton
                icon={X}
                label="Kaldır"
                onClick={() => onChange(slots.filter((row) => row.key !== slot.key))}
              />
            ) : null}
          </div>
          <div className="flex flex-wrap gap-4">
            <ModeRadio
              name={`form-mode-${slot.key}`}
              value="external"
              checked={slot.mode === 'external'}
              label="Başka adres"
              onPick={() => patchSlot(slot.key, { mode: 'external' })}
            />
            <ModeRadio
              name={`form-mode-${slot.key}`}
              value="skyforms"
              checked={slot.mode === 'skyforms'}
              label="Forms"
              onPick={() => patchSlot(slot.key, { mode: 'skyforms' })}
            />
          </div>
          {slot.mode === 'skyforms' ? (
            <div className="space-y-2">
              {isFeedbackSlotKey(slot.key) ? null : (
                <SkyformsFormPicker
                  formId={skyformsFormId(slot.url, origin)}
                  onPick={(form) =>
                    patchSlot(slot.key, { url: skyformsPublicUrl(form.id, origin) })
                  }
                />
              )}
              {bounceFor(slot) ? (
                <a
                  href={bounceFor(slot) ?? undefined}
                  onClick={(click) => leaveToSkyforms(slot, click)}
                  className="border-skylab-400/40 bg-skylab-500/10 text-skylab-300 hover:border-skylab-300/60 hover:bg-skylab-400/20 inline-flex h-8 items-center rounded-md border px-3 text-[13px] font-medium"
                >
                  {skyformsFormId(slot.url, origin) ? 'Taslağa git' : 'Form oluştur'}
                </a>
              ) : null}
              {skyformsFormId(slot.url, origin) ? (
                <Switch
                  checked={gates[slot.key] === 'open'}
                  onChange={(open) => void toggleGate(slot, open)}
                  label={gates[slot.key] === 'open' ? 'Form açık' : 'Form kapalı'}
                  hint={gates[slot.key] === 'loading' ? 'Okunuyor…' : 'Kapalı form yanıt almaz.'}
                />
              ) : null}
            </div>
          ) : null}
          {slot.mode === 'skyforms' && !isFeedbackSlotKey(slot.key) ? (
            // A Skyforms form is chosen above; an address by hand for an old Event
            <details className="space-y-2">
              <summary className="text-muted-foreground cursor-pointer text-[13px]/5">
                Gelişmiş
              </summary>
              {addressField(slot)}
            </details>
          ) : (
            addressField(slot)
          )}
          <label className="block space-y-1">
            <FieldLabel>Kısa adres</FieldLabel>
            <Field
              value={slot.alias}
              placeholder={humanFormAlias(
                ownerTeam,
                eventName,
                aliasYear(startLocal),
                slotExtra(slot),
              )}
              onChange={(e) => patchSlot(slot.key, { alias: e.target.value })}
            />
          </label>
          {inUse && isFormInUse(slot.url, inUse) ? (
            <FormInUseNotice
              inUse={inUse}
              newFormHref={
                skyformsFormId(slot.url, origin) ? newFormFrom(slot, inUse.formId) : null
              }
              onLeaveToSkyforms={(click) => leaveToSkyforms(slot, click)}
            />
          ) : null}
          {slot.mode === 'skyforms' &&
          !isFeedbackSlotKey(slot.key) &&
          reservedEventId &&
          skyformsFormId(slot.url, origin) ? (
            <FormMappingPanel
              eventId={reservedEventId}
              formId={skyformsFormId(slot.url, origin) as string}
              canSend={canSendTickets}
              canCollect={canCollect}
            />
          ) : null}
          {slot.alias ? (
            <p className="text-subtle-foreground text-[13px]/5">
              {publicShortUrl(shortAliasFromSlug(slot.alias))}
            </p>
          ) : null}
          <SaveButton
            type="button"
            disabled={pendingKey === slot.key || !slot.url.trim()}
            onClick={() => void createShort(slot)}
          >
            {pendingKey === slot.key ? 'Oluşturuluyor…' : 'Kısa link oluştur'}
          </SaveButton>
        </div>
      ))}
      {addable ? (
        <div className="space-y-2">
          <FieldLabel>Form ekle</FieldLabel>
          <div className="flex flex-wrap gap-2">
            <SaveButton type="button" onClick={() => addSlot('Yarışma')}>
              Yarışma
            </SaveButton>
            <SaveButton type="button" onClick={() => addSlot('CTF')}>
              CTF
            </SaveButton>
          </div>
          <div className="flex gap-2">
            <Field
              value={customLabel}
              placeholder="Özel ad"
              onChange={(e) => setCustomLabel(e.target.value)}
            />
            {/* lg is the 36px of the box beside it */}
            <SaveButton
              type="button"
              size="lg"
              disabled={!customLabel.trim()}
              onClick={() => {
                addSlot(customLabel);
                setCustomLabel('');
              }}
            >
              Ekle
            </SaveButton>
          </div>
        </div>
      ) : null}
      {note ? <p className="text-muted-foreground text-sm">{note}</p> : null}
      {error ? <p className="text-destructive text-sm">{error}</p> : null}
    </div>
  );
}

function FormInUseNotice({
  inUse,
  newFormHref,
  onLeaveToSkyforms,
}: {
  inUse: FormInUse;
  newFormHref: string | null;
  onLeaveToSkyforms: (click: MouseEvent) => void;
}) {
  return (
    <div className="space-y-2">
      <p className="text-destructive text-[13px]/5">
        {inUse.event ? (
          <>
            Bu form şu etkinlikte kullanılıyor:{' '}
            <a
              href={`/events/${encodeURIComponent(inUse.event.id)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="underline"
            >
              {inUse.event.name}
              <span className="sr-only"> (yeni sekmede açılır)</span>
            </a>
          </>
        ) : (
          'Bu form başka bir yerde kullanılıyor.'
        )}
      </p>
      {newFormHref ? (
        <a
          href={newFormHref}
          onClick={onLeaveToSkyforms}
          className="border-skylab-400/40 bg-skylab-500/10 text-skylab-300 hover:border-skylab-300/60 hover:bg-skylab-400/20 inline-flex h-8 items-center rounded-md border px-3 text-[13px] font-medium"
        >
          Bu formdan yeni form aç
        </a>
      ) : null}
    </div>
  );
}

function ModeRadio({
  name,
  value,
  checked,
  label,
  onPick,
}: {
  name: string;
  value: EventFormMode;
  checked: boolean;
  label: string;
  onPick: () => void;
}) {
  return (
    <label className="text-secondary-foreground flex items-center gap-2 text-[13px]/5">
      <input
        type="radio"
        name={name}
        value={value}
        checked={checked}
        onChange={onPick}
        className="accent-skylab-500"
      />
      {label}
    </label>
  );
}
