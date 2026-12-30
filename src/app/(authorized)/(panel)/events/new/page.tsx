'use client';

import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@skylab-kulubu/skylcn-ui';
import { useRouter, useSearchParams } from 'next/navigation';
import { PageHeader } from '@/components/layout/PageHeader';
import {
  emptyEventForm,
  EventIdentityFields,
  type EventFormState,
} from '@/components/scheduling/EventEditor';
import { CopyFromEarlierEvent } from '@/components/scheduling/CopyFromEarlierEvent';
import { EventLocationFields } from '@/components/scheduling/EventLocationFields';
import { DatePicker } from '@/components/forms/DatePicker';
import { teamsApi } from '@/lib/api/teams';
import { teamOptionLabels } from '@/lib/team-options';
import { useEventCreate } from '@/lib/use-event-create';
import { LoadError } from '@/components/chrome/LoadError';
import { dropFormReturn, formPlace, useFormReturn } from '@/components/scheduling/use-form-return';
import { saveEventWithSeason } from '@/lib/scheduling/save-event';
import { useNotify } from '@/lib/ui/use-notify';
import { coreProblemMessage } from '@/lib/core-problems';
import { eventFormIssue } from '@/lib/events-view';
import {
  FEEDBACK_SLOT_KEY,
  FORM_RETURN_REFUSED,
  formHandoffFromSearch,
  formReturnRefused,
} from '@/lib/event-forms';
import {
  clearEventDraft,
  eventDraftStorage,
  ensureReservedEventId,
  restoreEventEditor,
  writeEventDraft,
} from '@/lib/event-draft';
import { useAuth } from '@/context/AuthContext';
import { eventFormChanged } from '@/lib/event-draft';
import { linkedForms, newEventForm } from '@/lib/new-event';
import { useUnsavedChanges } from '@/lib/ui/use-unsaved-changes';
import { BUTTON_TEXT, TEXT_SECONDARY } from '@/lib/ui/type-scale';
import { PageSkeleton } from '@/components/chrome/PageSkeleton';

/**
 * Yeni etkinlik: five fields, like a new form in Forms; the Event opens as a
 * draft and the rest is set on its own pages (lib/new-event.ts).
 */
function NewEventPageContent() {
  const router = useRouter();
  const notify = useNotify();
  const searchParams = useSearchParams();
  const { user } = useAuth();
  const groups = user?.groups ?? [];
  // The group rule narrowed by core's event.create: a DK member creates nothing,
  // and one who leads a team creates for that team only
  const {
    canCreate,
    privilegedWriter: privileged,
    leaderTeams,
    ready: capabilitiesReady,
  } = useEventCreate(groups);
  const [ownerOptions, setOwnerOptions] = useState<string[]>([]);
  const [ownerLabels, setOwnerLabels] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState<EventFormState>(() =>
    emptyEventForm(privileged ? '' : (leaderTeams[0] ?? '')),
  );
  const [takeForm, formDialog] = useFormReturn();
  const [ready, setReady] = useState(false);
  const [saving, setSaving] = useState(false);
  // What an untouched form holds, to tell typed work from none
  const blank = useRef<EventFormState | null>(null);
  const dirty = useMemo(
    () => ready && blank.current !== null && eventFormChanged(blank.current, form),
    [ready, form],
  );
  const guard = useUnsavedChanges(dirty && !saving, {
    // "Değişiklikleri sil" drops the kept draft too: the next visit starts empty
    onDiscard: () => {
      clearEventDraft(eventDraftStorage(user?.id), window.location.href);
    },
  });

  function persist(next: EventFormState) {
    writeEventDraft(eventDraftStorage(user?.id), window.location.href, next);
  }

  function updateForm(next: EventFormState) {
    setForm(next);
    persist(next);
  }

  const [optionsFailed, setOptionsFailed] = useState(false);
  const [optionsTry, setOptionsTry] = useState(0);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      let teamsRead = true;
      // Every Team, listed on the sites or not; no Leader or management group
      const teamRows = await teamsApi.ownerTeams().catch(() => {
        teamsRead = false;
        return [];
      });
      const fromTeams = teamRows.map((t) => t.team);
      const options = privileged
        ? [...new Set([...fromTeams, ...leaderTeams])]
        : leaderTeams.length
          ? leaderTeams
          : fromTeams;
      if (cancelled) return;
      setOwnerOptions(options);
      setOwnerLabels(teamOptionLabels(teamRows));
      // A leader's own teams are known without the list; only the wider choice needs it
      setOptionsFailed(!teamsRead && !leaderTeams.length);
    })();
    return () => {
      cancelled = true;
    };
  }, [privileged, optionsTry]);

  useEffect(() => {
    // Not before core's capabilities: until then a YK member who also leads a team
    // reads as a leader, and the draft would start with that team as owner
    if (typeof window === 'undefined' || !capabilitiesReady) return;
    const handoff = formHandoffFromSearch(searchParams);
    if (formReturnRefused(searchParams)) {
      dropFormReturn();
      setError(FORM_RETURN_REFUSED);
    }
    const empty = emptyEventForm(privileged ? '' : (leaderTeams[0] ?? ''));
    blank.current = empty;
    const restore = (back: typeof handoff) => {
      const restored = ensureReservedEventId(
        newEventForm(
          restoreEventEditor(eventDraftStorage(user?.id), window.location.href, empty, back),
          empty,
        ),
      );
      setForm(restored);
      persist(restored);
      return restored;
    };
    const kept = restore(null);
    if (handoff) {
      const slot =
        handoff.formSlot === FEEDBACK_SLOT_KEY
          ? kept.feedbackSlot
          : kept.formSlots?.find((row) => row.key === handoff.formSlot);
      void takeForm({
        formUrl: handoff.formUrl,
        place: formPlace(handoff.formSlot, slot?.label),
        current: slot?.url,
        others: linkedForms(kept),
        // Shown on the page and saved with Oluştur: asked only when it takes another's place
        expected: !slot?.url.trim(),
        link: () => void restore(handoff),
        onLinked: () => undefined,
      });
    }
    setReady(true);
  }, [searchParams, privileged, capabilitiesReady, user?.id]);

  if (!capabilitiesReady) return <PageSkeleton variant="detail" />;
  if (!canCreate) {
    return (
      <p className="text-destructive text-sm">
        Yeni etkinlik yalnızca ekip lideri veya YK içindir.
      </p>
    );
  }

  const patch = (partial: Partial<EventFormState>) => updateForm({ ...form, ...partial });

  return (
    <div className="flex max-w-xl flex-col gap-5">
      <PageHeader
        title="Yeni etkinlik"
        description="Taslak olarak açılır. Kayıt, bilet ve öteki ayarlar etkinliğin sayfasında."
      />
      {!ready ? (
        <p className="text-subtle-foreground text-sm">Yükleniyor…</p>
      ) : (
        <form
          noValidate
          className="space-y-4"
          onSubmit={async (e) => {
            // The copy dialog's form sits in a portal, but React bubbles its submit up here
            if (e.target !== e.currentTarget) return;
            e.preventDefault();
            const issue = eventFormIssue(form);
            if (issue) {
              setError(issue);
              return;
            }
            setSaving(true);
            setError(null);
            try {
              const id = await saveEventWithSeason(form);
              clearEventDraft(eventDraftStorage(user?.id), window.location.href);
              notify.success('Etkinlik oluşturuldu');
              guard.allowLeave();
              router.push(`/events/${id}`);
            } catch (err) {
              setError(coreProblemMessage(err, 'Oluşturulamadı'));
            } finally {
              setSaving(false);
            }
          }}
        >
          {optionsFailed ? (
            <LoadError title="Ekipler yüklenemedi" onRetry={() => setOptionsTry((n) => n + 1)} />
          ) : null}
          <EventIdentityFields
            value={form}
            patch={patch}
            ownerOptions={ownerOptions}
            ownerLabels={ownerLabels}
            lockOwner={!privileged && leaderTeams.length === 1}
            ownerOptional={privileged}
            withDescription={false}
          />
          <div className="grid gap-3 sm:grid-cols-2">
            <DatePicker
              label="Başlangıç"
              value={form.startDate ?? ''}
              onChange={(startDate) => patch({ startDate })}
            />
            <DatePicker
              label="Bitiş"
              value={form.endDate ?? ''}
              onChange={(endDate) => patch({ endDate })}
            />
          </div>
          <EventLocationFields value={form} ownerTeam={form.ownerTeam} onChange={patch} nameOnly />
          {linkedForms(form).map((url) => (
            <p key={url} className={`text-subtle-foreground truncate ${TEXT_SECONDARY}`}>
              Bağlı form: {url}
            </p>
          ))}
          {error ? (
            <div role="alert" className="text-destructive text-sm">
              {error}
            </div>
          ) : null}
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <Button className={BUTTON_TEXT} type="submit" variant="primary" pending={saving}>
              Oluştur
            </Button>
            <Button
              className={BUTTON_TEXT}
              type="button"
              variant="ghost"
              onClick={() => guard.leave('/events')}
              disabled={saving}
            >
              Vazgeç
            </Button>
            <CopyFromEarlierEvent className="sm:ml-auto" />
          </div>
        </form>
      )}
      {guard.dialog}
      {formDialog}
    </div>
  );
}

export default function NewEventPage() {
  return (
    <Suspense fallback={<p className="text-subtle-foreground text-sm">Yükleniyor…</p>}>
      <NewEventPageContent />
    </Suspense>
  );
}
