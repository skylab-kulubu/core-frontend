'use client';

import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Section } from '@skylab-kulubu/skylcn-ui';
import { ArrowRight, Plus, X } from 'lucide-react';
import Link from 'next/link';
import { ActionButton } from '@/components/chrome/ActionButton';
import { Field } from '@/components/chrome/Field';
import { FieldLabel } from '@/components/chrome/FieldLabel';
import { ListItem } from '@/components/chrome/ListItem';
import { ListPanel } from '@/components/chrome/ListPanel';
import { LoadError } from '@/components/chrome/LoadError';
import { PickerDrawer } from '@/components/chrome/PickerDrawer';
import { SaveButton } from '@/components/chrome/SaveButton';
import { Select } from '@/components/chrome/Select';
import { Switch } from '@/components/chrome/Switch';
import { TextArea } from '@/components/chrome/TextArea';
import { DatePicker } from '@/components/forms/DatePicker';
import { PERSON_SEARCH_HINT } from '@/components/identity/use-person-search';
import { ProblemError } from '@/lib/api/core';
import { doorStaffApi } from '@/lib/api/door-staff';
import { eventsApi, type EventBody, type FeedbackMode } from '@/lib/api/events';
import type { EntryMode } from '@/lib/api/tickets';
import type { Season } from '@/lib/api/seasons';
import {
  emptyApplySlot,
  emptyFeedbackSlot,
  persistableFormFields,
  skyformsFormId,
  type EventFormSlot,
} from '@/lib/event-forms';
import type { FormInUse } from '@/lib/core-problems';
import type { EventMediaHint } from '@/lib/event-media';
import { capacityBelowTickets } from '@/lib/capacity';
import { AUTO_SEND_HINT, AUTO_SEND_LABEL } from '@/lib/certificate-rule';
import { NAMELESS_ACCOUNT } from '@/lib/door-staff-stats';
import {
  externalRegistrationIssue,
  isExternalRegistrationIssue,
  moveSkyformsLink,
  skyformsLinkIn,
  skyformsMoveTarget,
} from '@/lib/external-registration';
import { listStatus } from '@/lib/list-status';
import { pickerMatch } from '@/lib/picker';
import { EVENT_CARDS } from '@/lib/event-workspace';
import { TEXT_SECONDARY } from '@/lib/ui/type-scale';
import { useAttendanceMailOn } from '@/lib/use-app-can';
import { EventFormSlots } from './EventFormSlots';
import { EventLocationFields } from './EventLocationFields';
import { EventMediaFields } from './EventMediaFields';
import { EventThemeFields } from './EventThemeFields';
import { EventTicketImageFields } from './EventTicketImageFields';
import { useEventPersonSearch } from './use-event-person-search';

export type EventFormState = EventBody & {
  seasonId: string;
  imageIds: string[];
  formSlots: EventFormSlot[];
  /** The feedback form, saved as `feedbackFormUrl`/`feedbackFormAlias`. */
  feedbackSlot: EventFormSlot;
  reservedId?: string;
  /** Applying closed by hand (a saved event's Kayıt açık); a new event opens it. */
  registrationClosed?: boolean;
};

/** Where the feedback questions are (SPEC §2.1); "Oturum başına form" puts a form on each Session in Program. */
export const FEEDBACK_MODES: { value: FeedbackMode; label: string }[] = [
  { value: 'event', label: 'Etkinlik formu' },
  { value: 'per_session', label: 'Oturum başına form' },
  { value: 'event_with_sessions', label: 'Etkinlik formunda oturumlar' },
];

type EventEditorProps = {
  value: EventFormState;
  onChange: (next: EventFormState) => void;
  ownerOptions: string[];
  ownerLabels?: Record<string, string>;
  lockOwner?: boolean;
  seasons?: Season[];
  showSeason?: boolean;
  ownerOptional?: boolean;
  assignDoorStaff?: boolean;
  knownMedia?: EventMediaHint[];
  returnTo?: string;
  onLeaveToSkyforms?: () => void;
  /** The form the last save was refused for (`409 form_in_use`). */
  formInUse?: FormInUse | null;
  /** Who may edit the Event or add attendees: a form's mapping offers to send Tickets. */
  canSendTickets?: boolean;
  /** Said at the top of a section, such as choices that could not be loaded. */
  notices?: Partial<Record<EventEditorSectionId, ReactNode>>;
  /** The Sertifikalar tab, where the threshold and the counted Sessions are chosen. */
  certificatesHref?: string;
  /** An older core without the rule editor (no "Oturum sayısı"): the ratio is typed here. */
  legacyRules?: boolean;
  /** The ratio the Event was saved with, if any: kept as it is, a new one is refused. */
  storedRatio?: number;
  /** The saved Event's active Tickets (core `ticketCount`), for the lowered-capacity note. */
  activeTickets?: number;
  /** The saved Event's certificate template row; a new Event chooses one once saved. */
  certificateTemplate?: ReactNode;
  /** The saved Event's Co-organizers, saved on their own; a new Event adds them once saved. */
  organizers?: ReactNode;
};

/** Under a door's mail switch while core sends none (capabilities `features`). */
export const MAIL_OFF_HINT = 'Bu posta şu an kapalı.';

/** core's bound on the attendee note, in characters (docs/attendance-mail.md). */
export const ATTENDEE_NOTE_MAX = 1000;

/** core's bound on the ticket note, in characters (docs/ticket-note.md). */
export const TICKET_NOTE_MAX = 500;

/** The door's mode (core docs/venue-entry.md); `auto` is core's `null`. */
export const ENTRY_MODES: { value: EntryMode | 'auto'; label: string; hint: string }[] = [
  {
    value: 'auto',
    label: 'Otomatik',
    hint: 'Oturum varsa her oturumda kapı; yoksa günde bir etkinlik girişi.',
  },
  {
    value: 'per_session',
    label: 'Her oturumda kapı',
    hint: 'Kapı okutması seçilen oturumun yoklamasını yazar.',
  },
  {
    value: 'venue',
    label: 'Alana tek giriş',
    hint: 'Kapı kişiyi günde bir kez okutur; oturum yoklaması ekrandaki QR’la alınır.',
  },
];

/** The editor's sections in page order, for the jump list beside the form. */
export const EVENT_EDITOR_SECTIONS = [
  { id: 'temel', title: 'Temel bilgiler' },
  { id: 'duzenleyenler', title: 'Düzenleyenler' },
  { id: 'zaman', title: 'Zaman ve yer' },
  { id: 'basvuru', title: 'Kayıt ve form' },
  { id: 'bilet', title: 'Bilet ve kapı' },
  { id: 'gorunum', title: 'Görünüm' },
  { id: 'sertifika', title: 'Sertifika' },
  { id: 'yayin', title: 'Görünürlük ve yayın' },
] as const;

export type EventEditorSectionId = (typeof EVENT_EDITOR_SECTIONS)[number]['id'];

/** The section a form problem (eventFormIssue) belongs to, to jump there. */
export function sectionOfIssue(issue: string): EventEditorSectionId {
  if (isExternalRegistrationIssue(issue)) return 'basvuru';
  if (/adı/i.test(issue)) return 'temel';
  if (/vurgu/i.test(issue)) return 'gorunum';
  return 'zaman';
}

function EditorSection({
  id,
  title,
  children,
}: {
  id: EventEditorSectionId;
  title: string;
  children: ReactNode;
}) {
  return (
    <Section id={id} title={title} level={2} className="scroll-mt-28 md:scroll-mt-16">
      <div className="space-y-4 pt-3">{children}</div>
    </Section>
  );
}

export function emptyEventForm(ownerTeam = ''): EventFormState {
  return {
    // A new event takes the note and the door's mails; an edited one shows them once core sends them
    attendeeNote: '',
    ticketNote: '',
    attendanceWelcomeMail: true,
    attendanceRecordedMail: true,
    formResponsesAutoTicket: true,
    name: '',
    description: '',
    location: '',
    locationAddress: '',
    ownerTeam,
    formUrl: '',
    formAlias: '',
    extraFormUrls: [],
    formSlots: [emptyApplySlot()],
    externalRegistrationUrl: '',
    feedbackMode: 'event',
    feedbackAutoSend: true,
    feedbackSlot: emptyFeedbackSlot(),
    capacity: 0,
    startDate: '',
    endDate: '',
    linkedin: '',
    ranked: false,
    prizeInfo: '',
    seasonId: '',
    coverImageId: '',
    imageIds: [],
    attendanceRule: 'none',
    attendanceRatio: undefined,
    attendanceMinCount: null,
    // A new Event's certificates go out by hand until this is turned on
    attendanceAutoFinalize: false,
    doorStaffIds: [],
    registrationClosesAt: '',
  };
}

/**
 * The feedback form was closed in Skyforms: core cancels its reminders still
 * to go for good. An Event not created yet (its reserved id), or a core
 * without the call, answers 404: it has none to cancel.
 */
export async function closeFeedbackReminders(eventId: string | undefined, gate: string) {
  if (gate !== 'closed' || !eventId) return;
  try {
    await eventsApi.closeFeedback(eventId);
  } catch (err) {
    if (err instanceof ProblemError && err.status === 404) return;
    throw err;
  }
}

/** What the Skyforms note's button says, by where the form goes. */
const SKYFORMS_MOVE_LABEL = {
  apply: 'Başvuru formuna taşı',
  extra: 'Ek form olarak taşı',
  listed: 'Bağlantıyı sil',
} as const;

/**
 * "Dış kayıt bağlantısı": the form on another product (Microsoft Forms and
 * the like) where people register; anyone who reads the Event sees it.
 * Its registrations come in through Katılımcılar → İçe aktar. A Skyforms
 * address here writes no Ticket: the note offers to move it to the Form
 * slots (`onMove` gets them with the form in; the link is emptied).
 */
function ExternalRegistrationField({
  value,
  onChange,
  slots,
  onMove,
}: {
  value: string;
  onChange: (next: string) => void;
  slots: EventFormSlot[];
  onMove: (slots: EventFormSlot[]) => void;
}) {
  const issue = externalRegistrationIssue(value);
  const skyforms = issue ? null : skyformsLinkIn(value);
  const target = skyforms?.formUrl ? skyformsMoveTarget(slots, skyforms) : null;
  return (
    <div className="space-y-1">
      <label className="block space-y-1">
        <FieldLabel>Dış kayıt bağlantısı</FieldLabel>
        <Field
          type="url"
          inputMode="url"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="https://forms.office.com/…"
          aria-invalid={Boolean(issue)}
          aria-describedby="dis-kayit-ipucu"
        />
      </label>
      <span
        id="dis-kayit-ipucu"
        className={`${issue ? 'text-destructive' : skyforms ? 'text-warning' : 'text-subtle-foreground'} block ${TEXT_SECONDARY}`}
      >
        {issue ??
          (skyforms
            ? target === 'listed'
              ? 'Bu Forms formu zaten Kayıt ve form’da; bu bağlantı gerekmez.'
              : 'Forms formu: buradaki bağlantının yanıtları bilete dönmez. Formu yukarıdaki form alanına bağla.'
            : 'Kayıt başka bir formdaysa (Microsoft Forms vb.). Kayıtları Katılımcılar → İçe aktar ile bilete çevir.')}
      </span>
      {skyforms && target ? (
        <SaveButton type="button" onClick={() => onMove(moveSkyformsLink(slots, skyforms))}>
          {SKYFORMS_MOVE_LABEL[target]}
        </SaveButton>
      ) : null}
    </div>
  );
}

export function parseDoorStaffIds(raw: string): string[] {
  return raw
    .split(/[\s,]+/)
    .map((id) => id.trim())
    .filter(Boolean);
}

/** Jumps to the section a form problem is in, so the reader sees the field (the create page). */
export function showIssueSection(issue: string | undefined) {
  if (!issue || typeof document === 'undefined') return;
  document.getElementById(sectionOfIssue(issue))?.scrollIntoView({ block: 'start' });
}

/** What every group of the event's fields gets: the form's value and a way to change part of it. */
export type EventFieldsProps = {
  value: EventFormState;
  patch: (partial: Partial<EventFormState>) => void;
};

/** Ad, Sahip ekip, Açıklama (a new Event leaves Açıklama to its settings). */
export function EventIdentityFields({
  value,
  patch,
  ownerOptions,
  ownerLabels,
  lockOwner,
  ownerOptional,
  withDescription = true,
}: EventFieldsProps & {
  ownerOptions: string[];
  /** The options' labels by Team code ("WEBLAB · Web Geliştirme"); a code without one shows itself. */
  ownerLabels?: Record<string, string>;
  lockOwner?: boolean;
  ownerOptional?: boolean;
  withDescription?: boolean;
}) {
  return (
    <>
      <label className="block space-y-1">
        <FieldLabel>Ad</FieldLabel>
        <Field
          value={value.name}
          onChange={(e) => patch({ name: e.target.value })}
          required
          placeholder="Etkinlik adı"
        />
      </label>
      <label className="block space-y-1">
        <FieldLabel>Sahip ekip</FieldLabel>
        {ownerOptions.length > 0 ? (
          <Select
            value={value.ownerTeam}
            disabled={lockOwner}
            onChange={(e) => patch({ ownerTeam: e.target.value })}
            required={!ownerOptional}
          >
            <option value="">{ownerOptional ? 'Yok' : 'Seçiniz'}</option>
            {ownerOptions.map((team) => (
              <option key={team} value={team}>
                {ownerLabels?.[team] ?? team}
              </option>
            ))}
          </Select>
        ) : (
          <Field
            value={value.ownerTeam}
            onChange={(e) => patch({ ownerTeam: e.target.value })}
            required={!ownerOptional}
            placeholder="WEBLAB"
            disabled={lockOwner}
          />
        )}
      </label>
      {withDescription ? (
        <label className="block space-y-1">
          <FieldLabel>Açıklama</FieldLabel>
          <TextArea
            rows={4}
            value={value.description}
            onChange={(e) => patch({ description: e.target.value })}
          />
        </label>
      ) : null}
    </>
  );
}

/** Kapak and Galeri. */
export function EventCoverFields({
  value,
  patch,
  knownMedia = [],
}: EventFieldsProps & { knownMedia?: EventMediaHint[] }) {
  return (
    <EventMediaFields
      ownerTeam={value.ownerTeam}
      coverImageId={value.coverImageId ?? ''}
      imageIds={value.imageIds ?? []}
      knownMedia={knownMedia}
      onCover={(id) => patch({ coverImageId: id })}
      onGallery={(ids) => patch({ imageIds: ids })}
    />
  );
}

/** Başlangıç, Bitiş and the place; `notice` is said under the dates. */
export function EventScheduleFields({
  value,
  patch,
  notice,
}: EventFieldsProps & { notice?: ReactNode }) {
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2">
        <DatePicker
          label="Başlangıç"
          value={value.startDate ?? ''}
          onChange={(startDate) => patch({ startDate })}
        />
        <DatePicker
          label="Bitiş"
          value={value.endDate ?? ''}
          onChange={(endDate) => patch({ endDate })}
        />
      </div>
      {notice}
      <EventLocationFields value={value} ownerTeam={value.ownerTeam} onChange={patch} />
    </>
  );
}

/** Where the Skyforms editor goes from a form slot and comes back to. */
type SkyformsTrip = {
  returnTo?: string;
  onLeaveToSkyforms?: () => void;
  /** The form the last save was refused for (`409 form_in_use`). */
  formInUse?: FormInUse | null;
};

/** The registration form slots, "Otomatik bilet gönder" and the external registration link. */
export function EventRegistrationFormFields({
  value,
  patch,
  returnTo,
  onLeaveToSkyforms,
  formInUse,
  canSendTickets,
  canCollect,
}: EventFieldsProps & SkyformsTrip & { canSendTickets?: boolean; canCollect?: boolean }) {
  const slots = value.formSlots?.length ? value.formSlots : [emptyApplySlot()];
  return (
    <>
      <EventFormSlots
        slots={slots}
        eventName={value.name}
        ownerTeam={value.ownerTeam}
        startLocal={value.startDate ?? ''}
        reservedEventId={value.reservedId}
        returnTo={returnTo}
        onLeaveToSkyforms={onLeaveToSkyforms}
        inUse={formInUse}
        canSendTickets={canSendTickets}
        canCollect={canCollect}
        onChange={(formSlots) => patch({ formSlots, ...persistableFormFields(formSlots) })}
      />
      {/* An older core sends none: not offered */}
      {value.formResponsesAutoTicket !== undefined ? (
        <Switch
          checked={value.formResponsesAutoTicket}
          onChange={(formResponsesAutoTicket) => patch({ formResponsesAutoTicket })}
          label="Otomatik bilet gönder"
          hint={
            value.formResponsesAutoTicket
              ? 'Formda kabul edilen yeni yanıta bilet gider.'
              : 'Yeni yanıtlar Katılımcılar’da bilet bekler.'
          }
        />
      ) : null}
      <ExternalRegistrationField
        value={value.externalRegistrationUrl ?? ''}
        onChange={(externalRegistrationUrl) => patch({ externalRegistrationUrl })}
        slots={slots}
        onMove={(formSlots) =>
          patch({
            externalRegistrationUrl: '',
            formSlots,
            ...persistableFormFields(formSlots),
          })
        }
      />
    </>
  );
}

/** "Etkinlik bitince gönder": the feedback mail's switch. */
export function FeedbackAutoSendSwitch({ value, patch }: EventFieldsProps) {
  return (
    <Switch
      checked={value.feedbackAutoSend ?? true}
      onChange={(checked) => patch({ feedbackAutoSend: checked })}
      label="Etkinlik bitince gönder"
      hint="Bitişten 2 saat sonra katılanlara e-postayla gider."
    />
  );
}

/** Geri bildirim: where the questions are, and the feedback form. */
export function EventFeedbackFormFields({
  value,
  patch,
  returnTo,
  onLeaveToSkyforms,
  formInUse,
}: EventFieldsProps & SkyformsTrip) {
  return (
    <>
      <label className="block space-y-1">
        <FieldLabel>Geri bildirim</FieldLabel>
        <Select
          value={value.feedbackMode ?? 'event'}
          onChange={(e) => patch({ feedbackMode: e.target.value as FeedbackMode })}
        >
          {FEEDBACK_MODES.map((mode) => (
            <option key={mode.value} value={mode.value}>
              {mode.label}
            </option>
          ))}
        </Select>
      </label>
      <EventFormSlots
        slots={[value.feedbackSlot ?? emptyFeedbackSlot()]}
        eventName={value.name}
        ownerTeam={value.ownerTeam}
        startLocal={value.startDate ?? ''}
        reservedEventId={value.reservedId}
        returnTo={returnTo}
        onLeaveToSkyforms={onLeaveToSkyforms}
        addable={false}
        inUse={formInUse}
        onGateChange={(_, gate) => closeFeedbackReminders(value.reservedId, gate)}
        onChange={([feedbackSlot]) => patch({ feedbackSlot: feedbackSlot ?? emptyFeedbackSlot() })}
      />
    </>
  );
}

/** Kontenjan, Son kayıt and the waiting list. */
export function EventCapacityFields({
  value,
  patch,
  activeTickets,
}: EventFieldsProps & { activeTickets?: number }) {
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block space-y-1">
          <FieldLabel>Kontenjan</FieldLabel>
          <Field
            type="number"
            min={0}
            value={Number.isFinite(value.capacity) ? value.capacity : 0}
            onChange={(e) => patch({ capacity: Number(e.target.value) || 0 })}
            aria-describedby="kontenjan-ipucu"
          />
          <span id="kontenjan-ipucu" className={`text-subtle-foreground block ${TEXT_SECONDARY}`}>
            {capacityBelowTickets(value.capacity, activeTickets)
              ? `${activeTickets} kayıt var. Kimse çıkarılmaz; yeni kayıt ${
                  (value.waitlistEnabled ?? true) ? 'sıraya girer' : 'alınmaz'
                }.`
              : '0 = sınırsız'}
          </span>
        </label>
        <DatePicker
          label="Son kayıt"
          value={value.registrationClosesAt ?? ''}
          onChange={(registrationClosesAt) => patch({ registrationClosesAt })}
        />
      </div>
      {value.capacity > 0 ? (
        <Switch
          checked={value.waitlistEnabled ?? true}
          onChange={(waitlistEnabled) => patch({ waitlistEnabled })}
          label="Bekleme listesi açık"
          hint={
            (value.waitlistEnabled ?? true)
              ? 'Dolunca yeni kayıt sıraya girer; yer açılınca sıradaki bilet alır.'
              : 'Dolunca kayıt alınmaz.'
          }
        />
      ) : null}
    </>
  );
}

/** Bilet duyurusu, when core sends it. */
export function TicketNoteField({ value, patch }: EventFieldsProps) {
  if (value.ticketNote === undefined) return null;
  return (
    <div className="space-y-1">
      <label className="block space-y-1">
        <FieldLabel>Bilet duyurusu</FieldLabel>
        <TextArea
          rows={2}
          maxLength={TICKET_NOTE_MAX}
          placeholder="WhatsApp grubu: https://chat.whatsapp.com/…"
          value={value.ticketNote}
          onChange={(e) => patch({ ticketNote: e.target.value })}
          aria-describedby="bilet-duyurusu-ipucu"
        />
      </label>
      <span id="bilet-duyurusu-ipucu" className={`text-subtle-foreground block ${TEXT_SECONDARY}`}>
        Bilet postasında ve hatırlatmada görünür. https bağlantıları tıklanır.
      </span>
    </div>
  );
}

/** Kapı düzeni. */
export function EntryModeField({ value, patch }: EventFieldsProps) {
  return (
    <label className="block space-y-1">
      <FieldLabel>Kapı düzeni</FieldLabel>
      <Select
        value={value.entryMode ?? 'auto'}
        onChange={(change) =>
          patch({
            entryMode: change.target.value === 'auto' ? null : (change.target.value as EntryMode),
          })
        }
        aria-describedby="kapi-duzeni-ipucu"
      >
        {ENTRY_MODES.map((mode) => (
          <option key={mode.value} value={mode.value}>
            {mode.label}
          </option>
        ))}
      </Select>
      <span id="kapi-duzeni-ipucu" className={`text-subtle-foreground block ${TEXT_SECONDARY}`}>
        {ENTRY_MODES.find((mode) => mode.value === (value.entryMode ?? 'auto'))?.hint}
      </span>
    </label>
  );
}

/** The door's mails as switches; the day's summary only where core knows it. */
export const ATTENDANCE_MAILS = [
  {
    key: 'attendanceWelcomeMail',
    feature: 'welcome',
    label: 'Hoş geldin postası',
    hint: 'Kişinin günün ilk girişinden 2 dakika sonra gider.',
  },
  {
    key: 'attendanceRecordedMail',
    feature: 'recorded',
    label: 'Katılım postası',
    hint: 'Her oturum yoklamasından 2 dakika sonra gider; kaç oturuma katıldığını yazar.',
  },
  {
    key: 'attendanceSummaryMail',
    feature: 'summary',
    label: 'Gün sonu özeti',
    hint: 'Günün son oturumundan 30 dakika sonra, o gün yoklaması alınanlara gider.',
  },
] as const;

export function AttendanceMailSwitch({
  value,
  patch,
  mail,
}: EventFieldsProps & { mail: (typeof ATTENDANCE_MAILS)[number] }) {
  // Off on core (ATTENDANCE_MAIL): the switch is greyed out, the Event's value kept
  const mails = useAttendanceMailOn();
  const on = mails[mail.feature];
  // A new event holds no value for the summary: core says whether it knows it
  if (mail.feature === 'summary' && value[mail.key] === undefined && !mails.hasSummary) return null;
  return (
    <Switch
      checked={on && (value[mail.key] ?? true)}
      onChange={(checked) => patch({ [mail.key]: checked })}
      label={mail.label}
      hint={on ? mail.hint : MAIL_OFF_HINT}
      disabled={!on}
    />
  );
}

/** Katılımcı notu: the organizer's note in the welcome mail. */
export function AttendeeNoteField({ value, patch }: EventFieldsProps) {
  if (value.attendeeNote === undefined) return null;
  return (
    <label className="block space-y-1">
      <FieldLabel>Katılımcı notu</FieldLabel>
      <TextArea
        rows={3}
        maxLength={ATTENDEE_NOTE_MAX}
        placeholder="Wi-Fi, salon tarifi"
        value={value.attendeeNote}
        onChange={(e) => patch({ attendeeNote: e.target.value })}
      />
    </label>
  );
}

/** What the list says of a door staff: core's name and e-mail (an older core sends no e-mail). */
type NamedStaff = { name: string; email?: string };

/** What a door staff without a name reads as: while core is asked, after it, or if it failed. */
const UNNAMED = {
  loading: 'Yükleniyor…',
  ready: NAMELESS_ACCOUNT,
  failed: 'Adı yüklenemedi',
} as const;

/**
 * The names of the event's door staff, from its own list (GET /v1/events/{id}/door-staff): a
 * Leader who assigns them may not read the club's users. Read again when an id comes that it has
 * no name for; `add` names one just picked, who is not on core's list before the save.
 */
function useDoorStaffNames(eventId: string, ids: readonly string[]) {
  const [people, setPeople] = useState<ReadonlyMap<string, NamedStaff>>(new Map());
  const [status, setStatus] = useState<keyof typeof UNNAMED>('loading');
  const read = useCallback(async () => {
    try {
      const { items } = await doorStaffApi.list(eventId);
      setPeople((known) => {
        const next = new Map(known);
        for (const { id, name, email } of items) {
          if (!next.has(id)) next.set(id, { name: name.trim() || UNNAMED.ready, email });
        }
        return next;
      });
      setStatus('ready');
    } catch {
      setStatus('failed');
    }
  }, [eventId]);
  const key = ids.join(',');

  useEffect(() => {
    if (key && key.split(',').some((id) => !people.has(id))) void read();
  }, [key, read]);

  const add = (id: string, person: NamedStaff) =>
    setPeople((known) => new Map(known).set(id, person));
  return { people, status, read, add };
}

/** Kapı görevlileri: who scans at the door, chosen from the club's people. */
export function DoorStaffField({
  value,
  patch,
  eventId,
  refusedId,
  label = true,
}: EventFieldsProps & {
  eventId: string;
  /** The person core refused at the last save (`door_staff_invalid`): their row says so. */
  refusedId?: string;
  /** Off where the card's own title names it. */
  label?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const search = useEventPersonSearch(eventId, open, query);
  const ids = value.doorStaffIds ?? [];
  const { people, status, read, add } = useDoorStaffNames(eventId, ids);

  return (
    <div className="space-y-2">
      <div className={label ? 'flex items-center justify-between' : 'flex justify-end'}>
        {label ? <FieldLabel>Kapı görevlileri</FieldLabel> : null}
        <ActionButton
          icon={Plus}
          variant="primary"
          label="Kişi ekle"
          onClick={() => {
            setQuery('');
            setOpen(true);
          }}
        />
      </div>
      {status === 'failed' ? (
        <LoadError title="Görevlilerin adları yüklenemedi" onRetry={read} />
      ) : null}
      <ListPanel
        status={listStatus({
          loading: false,
          rowCount: ids.length,
          emptyMessage: 'Atanmış kişi yok',
        })}
      >
        {ids.map((id) => {
          const person = people.get(id);
          return (
            <ListItem
              key={id}
              title={person?.name ?? UNNAMED[status]}
              subtitle={
                [person?.email, id === refusedId ? 'Etkin hesabı yok' : null]
                  .filter(Boolean)
                  .join(' · ') || undefined
              }
              trailing={
                <ActionButton
                  icon={X}
                  label="Kaldır"
                  onClick={() => patch({ doorStaffIds: ids.filter((row) => row !== id) })}
                />
              }
            />
          );
        })}
      </ListPanel>
      <PickerDrawer
        open={open}
        onClose={() => setOpen(false)}
        title="Kapı görevlisi ekle"
        query={query}
        onQuery={setQuery}
        placeholder="Ad, e-posta"
        loading={search.loading}
        failed={search.failed}
        note={search.note}
        options={search.people
          .filter(
            (person) =>
              !ids.includes(person.id) &&
              pickerMatch(query, person.email, person.firstName, person.lastName),
          )
          .map((person) => ({
            id: person.id,
            title: `${person.firstName} ${person.lastName}`.trim() || person.email,
            subtitle: person.email,
          }))}
        emptyMessage={search.ready ? 'Kullanıcı yok' : PERSON_SEARCH_HINT}
        onPick={(picked) => {
          const person = search.people.find((row) => row.id === picked);
          if (person) {
            const name = `${person.firstName} ${person.lastName}`.trim() || person.email;
            add(person.id, { name, email: person.email });
          }
          patch({ doorStaffIds: [...ids, picked] });
          setOpen(false);
        }}
      />
    </div>
  );
}

/** Tema and the ticket's accent colour. */
export function EventAppearanceFields({ value, patch }: EventFieldsProps) {
  // The linked Skyforms forms, the application form first: whose theme the editor offers
  const formIds = (value.formSlots ?? [])
    .map((slot) => skyformsFormId(slot.url.trim()))
    .filter((id): id is string => Boolean(id));
  return (
    <EventThemeFields
      theme={value.theme}
      ticketAccentColor={value.ticketAccentColor}
      onChange={patch}
      formIds={formIds}
    />
  );
}

/** Yıl (for YK and ADMIN), Sıralamalı, Ödül and LinkedIn. */
export function EventVisibilityFields({
  value,
  patch,
  seasons = [],
  showSeason,
}: EventFieldsProps & { seasons?: Season[]; showSeason?: boolean }) {
  return (
    <>
      {showSeason ? (
        <label className="block space-y-1">
          <FieldLabel>Yıl</FieldLabel>
          <Select value={value.seasonId} onChange={(e) => patch({ seasonId: e.target.value })}>
            <option value="">Yok</option>
            {seasons.map((season) => (
              <option key={season.id} value={season.id}>
                {season.name}
              </option>
            ))}
          </Select>
        </label>
      ) : null}
      <Switch
        checked={value.ranked}
        onChange={(checked) => patch({ ranked: checked })}
        label="Sıralamalı"
      />
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block space-y-1">
          <FieldLabel>Ödül</FieldLabel>
          <Field
            value={value.prizeInfo ?? ''}
            onChange={(e) => patch({ prizeInfo: e.target.value })}
          />
        </label>
        <label className="block space-y-1">
          <FieldLabel>LinkedIn</FieldLabel>
          <Field
            value={value.linkedin ?? ''}
            onChange={(e) => patch({ linkedin: e.target.value })}
          />
        </label>
      </div>
    </>
  );
}

/**
 * The create page's form: every field of a new event on one page, in sections. A saved event's
 * fields live on the pages they belong to (its Etkinlik ayarları, Katılımcılar › Kayıt ayarları,
 * Kapı, Postalar, Sertifikalar), each card saved on its own.
 */
export function EventEditor({
  value,
  onChange,
  ownerOptions,
  ownerLabels,
  lockOwner,
  seasons = [],
  showSeason,
  ownerOptional,
  assignDoorStaff,
  knownMedia = [],
  returnTo,
  onLeaveToSkyforms,
  formInUse,
  canSendTickets,
  notices = {},
  certificatesHref,
  legacyRules,
  storedRatio,
  activeTickets,
  certificateTemplate,
  organizers,
}: EventEditorProps) {
  const patch = (partial: Partial<EventFormState>) => onChange({ ...value, ...partial });
  const fields = { value, patch };
  const trip = { returnTo, onLeaveToSkyforms, formInUse };

  return (
    <div className="space-y-10">
      <EditorSection id="temel" title="Temel bilgiler">
        {notices.temel}
        <EventIdentityFields
          {...fields}
          ownerOptions={ownerOptions}
          ownerLabels={ownerLabels}
          lockOwner={lockOwner}
          ownerOptional={ownerOptional}
        />
        <EventCoverFields {...fields} knownMedia={knownMedia} />
      </EditorSection>
      <EditorSection id="duzenleyenler" title="Düzenleyenler">
        {organizers ?? (
          <p className={`text-subtle-foreground ${TEXT_SECONDARY}`}>
            Ortak düzenleyenler kaydettikten sonra eklenir
          </p>
        )}
      </EditorSection>
      <EditorSection id="zaman" title="Zaman ve yer">
        {notices.zaman}
        <EventScheduleFields {...fields} />
      </EditorSection>
      <EditorSection id="basvuru" title="Kayıt ve form">
        {notices.basvuru}
        <EventRegistrationFormFields {...fields} {...trip} canSendTickets={canSendTickets} />
        <div className="space-y-2">
          <EventFeedbackFormFields {...fields} {...trip} />
          <FeedbackAutoSendSwitch {...fields} />
        </div>
      </EditorSection>
      <EditorSection id="bilet" title="Bilet ve kapı">
        {notices.bilet}
        <EventCapacityFields {...fields} activeTickets={activeTickets} />
        <TicketNoteField {...fields} />
        <EntryModeField {...fields} />
        {/* An older core sends no switches: they are not offered */}
        {value.attendanceWelcomeMail !== undefined ? (
          <>
            {ATTENDANCE_MAILS.map((mail) => (
              <AttendanceMailSwitch key={mail.key} {...fields} mail={mail} />
            ))}
          </>
        ) : null}
        <AttendeeNoteField {...fields} />
        {assignDoorStaff ? (
          <div id={EVENT_CARDS.doorStaff} className="scroll-mt-28 md:scroll-mt-16">
            <DoorStaffField {...fields} eventId={value.reservedId ?? ''} />
          </div>
        ) : null}
      </EditorSection>
      <EditorSection id="gorunum" title="Görünüm">
        {notices.gorunum}
        <EventAppearanceFields {...fields} />
        <EventTicketImageFields
          eventId={value.reservedId}
          coverImageId={value.coverImageId ?? ''}
          knownMedia={knownMedia}
          theme={value.theme}
        />
      </EditorSection>
      <EditorSection id="sertifika" title="Sertifika">
        {notices.sertifika}
        <label className="block space-y-1">
          <FieldLabel>Sertifika kuralı</FieldLabel>
          <Select
            value={value.attendanceRule ?? 'none'}
            onChange={(e) =>
              patch({
                attendanceRule: e.target.value,
                attendanceRatio:
                  e.target.value === 'ratio'
                    ? (value.attendanceRatio ?? storedRatio ?? 0.75)
                    : undefined,
                // The threshold is chosen on the Sertifikalar tab; until then the default
                attendanceMinCount: null,
              })
            }
          >
            <option value="none">Yok</option>
            <option value="once">En az bir oturum</option>
            {legacyRules ? null : <option value="count">Oturum sayısı</option>}
            {/* A new ratio is refused by core: only an Event that has one keeps it */}
            {legacyRules || storedRatio ? (
              <option value="ratio">
                {legacyRules ? 'Oran' : `Oran (%${Math.round((storedRatio ?? 0) * 100)})`}
              </option>
            ) : null}
          </Select>
        </label>
        {!legacyRules && (value.attendanceRule === 'count' || value.attendanceRule === 'ratio') ? (
          certificatesHref ? (
            <Link
              href={certificatesHref}
              className={`text-skylab-300 hover:text-foreground inline-flex items-center gap-1 ${TEXT_SECONDARY}`}
            >
              Eşiği ve oturumları Sertifikalar sekmesinde seç
              <ArrowRight className="size-3.5" aria-hidden />
            </Link>
          ) : (
            <p className={`text-subtle-foreground ${TEXT_SECONDARY}`}>
              Eşik, etkinlik oluşturulduktan sonra Sertifikalar sekmesinde seçilir.
            </p>
          )
        ) : null}
        {/* An older core sends no switch: it is not offered */}
        {(value.attendanceRule ?? 'none') !== 'none' &&
        typeof value.attendanceAutoFinalize === 'boolean' ? (
          <Switch
            checked={value.attendanceAutoFinalize}
            onChange={(attendanceAutoFinalize) => patch({ attendanceAutoFinalize })}
            label={AUTO_SEND_LABEL}
            hint={AUTO_SEND_HINT}
          />
        ) : null}
        {legacyRules && value.attendanceRule === 'ratio' ? (
          <label className="block space-y-1">
            <FieldLabel>Katılım oranı</FieldLabel>
            <Field
              type="number"
              min={0.01}
              max={1}
              step={0.01}
              value={value.attendanceRatio ?? 0.75}
              onChange={(e) => patch({ attendanceRatio: Number(e.target.value) })}
            />
          </label>
        ) : null}
        <div className="space-y-1">
          <FieldLabel>Şablon</FieldLabel>
          {certificateTemplate ?? (
            <p className={`text-subtle-foreground ${TEXT_SECONDARY}`}>
              Kaydettikten sonra şablon seçilir
            </p>
          )}
        </div>
      </EditorSection>
      <EditorSection id="yayin" title="Görünürlük ve yayın">
        {notices.yayin}
        <EventVisibilityFields {...fields} seasons={seasons} showSeason={showSeason} />
      </EditorSection>
    </div>
  );
}
