'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { Button, MenuItem, Notice } from '@skylab-kulubu/skylcn-ui';
import {
  Archive,
  Ban,
  Copy,
  DoorClosed,
  DoorOpen,
  FileEdit,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { PageSkeleton } from '@/components/chrome/PageSkeleton';
import { SaveButton } from '@/components/chrome/SaveButton';
import { StateCard } from '@/components/chrome/StateCard';
import { useChromeCrumbName } from '@/components/layout/chrome-crumb-names';
import type { EventFormState } from '@/components/scheduling/EventEditor';
import { useEventCopy } from '@/components/scheduling/EventCopyDialog';
import { EventShell } from '@/components/scheduling/overview/EventShell';
import {
  eventStatusActions,
  useEventStatusActions,
  useEventStatusRights,
} from '@/components/scheduling/use-event-status-actions';
import { useAuth } from '@/context/AuthContext';
import { certificatesApi, type CertificateEventSummary } from '@/lib/api/certificates';
import { competitorsApi, type Competitor } from '@/lib/api/competitors';
import { ProblemError } from '@/lib/api/core';
import { eventDaysApi, type EventDay } from '@/lib/api/eventDays';
import { eventsApi, type CoreEvent, type EventViewer } from '@/lib/api/events';
import type { Person } from '@/lib/api/identity';
import { rafflesApi } from '@/lib/api/raffles';
import { seasonsApi, type Season } from '@/lib/api/seasons';
import { sessionsApi, type EventSession } from '@/lib/api/sessions';
import { teamsApi, type PublicTeam } from '@/lib/api/teams';
import { teamOptionLabels } from '@/lib/team-options';
import { ticketsApi, type Ticket } from '@/lib/api/tickets';
import { urlsApi } from '@/lib/api/urls';
import {
  canBindCertificateTemplates,
  canIssueCertificates,
  canManageCompetitors,
  canReadCertificates,
  canRevokeCertificates,
  canUseCertificateWorkspace,
  canWriteEvent,
  isPrivileged,
} from '@/lib/auth/groups';
import { coreProblemMessage, formInUseOf, type FormInUse } from '@/lib/core-problems';
import { copySkippedLines, takeCopySkipped } from '@/lib/event-copy';
import { clearEventDraft, formStateFromEvent, restoreEventEditor } from '@/lib/event-draft';
import {
  APPLY_SLOT_KEY,
  FEEDBACK_SLOT_KEY,
  FORM_RETURN_REFUSED,
  formHandoffFromSearch,
  formReturnRefused,
  formsAdminOrigin,
  replacesForm,
  skyformsEditHref,
  skyformsFormId,
} from '@/lib/event-forms';
import { openEventMail } from '@/lib/event-mail';
import { publicMediaUrl } from '@/lib/event-media';
import {
  EVENT_CARDS,
  eventFileCount,
  eventListPage,
  eventPageFromPath,
  eventRegistrationSettingsHref,
  eventTabFromPath,
  eventTabHref,
  legacyEventAnchorHref,
  showsCompetitionTab,
  withCard,
} from '@/lib/event-workspace';
import { eventDisplayStatus, eventStatusOf } from '@/lib/events-view';
import { lookupPeople } from '@/lib/people-lookup';
import { changeNoticeFor, type ChangeNotice } from '@/lib/scheduling/change-notice';
import { saveEventWithSeason } from '@/lib/scheduling/save-event';
import { linkSessionFeedbackForm, sessionIdOfFeedbackSlot } from '@/lib/session-feedback';
import { useConfirm } from '@/lib/ui/use-confirm';
import { useNotify } from '@/lib/ui/use-notify';
import {
  canAssignEventTicket,
  canCancelEventTicket,
  canDeskCheckIn,
  canListEventTickets,
  ticketOwnerPeople,
} from '@/lib/tickets-ui';
import { useCapabilities } from '@/lib/capabilities-context';
import {
  leaderTeamsOf,
  teamDecision,
  useTeamDecide,
  viewerDecision,
  type TeamDecide,
} from '@/lib/use-app-can';
import { BUTTON_TEXT } from '@/lib/ui/type-scale';
import { useUnsavedChanges } from '@/lib/ui/use-unsaved-changes';

/** What the reader may do in this event; each tab shows or hides its parts by these. */
export type EventPermissions = Readonly<{
  canMutate: boolean;
  canDelete: boolean;
  canCompetitors: boolean;
  canTickets: boolean;
  canAssign: boolean;
  /** Cancelling a ticket and taking it back: who edits the event (core), never DK. */
  canCancelTickets: boolean;
  /** Writing to the ticket holders; false while core's event messages are off, and for DK. */
  canMessage: boolean;
  canDesk: boolean;
  /** `canDesk` whatever the event's status: a cancelled event's screen links can still be revoked. */
  canDoor: boolean;
  canCertificates: boolean;
  canReadIssuedCertificates: boolean;
  canIssueCertificate: boolean;
  canBindCertificate: boolean;
  canRevokeCertificate: boolean;
}>;

export function eventPermissions(
  groups: string[],
  roles: string[],
  event: CoreEvent,
  doorAccess: boolean,
): EventPermissions {
  const team = event.ownerTeam;
  return {
    canMutate: canWriteEvent(groups, team, 'update'),
    canDelete: canWriteEvent(groups, team, 'delete'),
    canCompetitors: canManageCompetitors(groups, team),
    canTickets: canListEventTickets(groups, team, roles),
    canAssign: canAssignEventTicket(groups, team),
    canCancelTickets: canCancelEventTicket(groups, team),
    // Only core knows whether its messages are on
    canMessage: false,
    canDesk: canDeskCheckIn(groups, team) || doorAccess,
    canDoor: canDeskCheckIn(groups, team) || doorAccess,
    // Who edits the event sets its certificate rule and template there too
    canCertificates:
      canUseCertificateWorkspace(groups, roles, team) || canWriteEvent(groups, team, 'update'),
    canReadIssuedCertificates: canReadCertificates(groups, roles, team),
    canIssueCertificate: canIssueCertificates(groups, roles, team),
    canBindCertificate: canBindCertificateTemplates(groups, roles, team),
    canRevokeCertificate: canRevokeCertificates(groups, roles, team),
  };
}

/**
 * core's decisions for the event's Owner team (`decide`, see teamDecision),
 * the group rule's permissions standing in only when core's capabilities cannot
 * be read: a DK member reads the event and its tabs but gets no write, and a
 * Leader of a Team above leads a Sub-team's event (core ticket 12), which the
 * group rule cannot see. Door check-in stays open to the event's door staff.
 */
export function withTeamCapabilities(
  can: EventPermissions,
  ownerTeam: string,
  decide: TeamDecide,
  doorAccess: boolean,
  viewer?: EventViewer,
): EventPermissions {
  // core's decision on this Event (viewer.can: its Co-organizers too) first, the team's after
  const team = (key: string, groupRule: boolean) =>
    viewerDecision({ viewer }, key) ?? decide(ownerTeam, key, groupRule);
  return {
    canMutate: team('event.update', can.canMutate),
    canDelete: team('event.delete', can.canDelete),
    canCompetitors: team('competitor.update', can.canCompetitors),
    canTickets: team('ticket.read', can.canTickets),
    canAssign: team('ticket.assign', can.canAssign),
    canCancelTickets: team('event.update', can.canCancelTickets),
    canMessage: team('event.message', can.canMessage),
    canDesk: doorAccess || team('door.checkIn', can.canDesk),
    canDoor: doorAccess || team('door.checkIn', can.canDoor),
    // The tab: any certificate decision of the team, or editing the event (its rule and template)
    canCertificates:
      team('certificate.read', can.canCertificates) ||
      ['certificate.issue', 'certificate.revoke', 'certificateTemplate.assign'].some((key) =>
        team(key, false),
      ) ||
      team('event.update', false),
    canReadIssuedCertificates: team('certificate.read', can.canReadIssuedCertificates),
    canIssueCertificate: team('certificate.issue', can.canIssueCertificate),
    canBindCertificate: team('certificateTemplate.assign', can.canBindCertificate),
    canRevokeCertificate: team('certificate.revoke', can.canRevokeCertificate),
  };
}

/**
 * A cancelled Event takes no new person, check-in or certificate (core
 * refuses them): its add, door and issue buttons go until the cancellation
 * is undone. Reading stays.
 */
export function withEventStatus(can: EventPermissions, event: CoreEvent): EventPermissions {
  if (eventStatusOf(event) !== 'cancelled') return can;
  return { ...can, canAssign: false, canDesk: false, canIssueCertificate: false };
}

/** "12 Ekim 2026" for the cancellation band. */
function cancelledOn(at: string | undefined): string {
  const date = at ? new Date(at) : null;
  if (!date || Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('tr-TR', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(date);
}

/**
 * The saved event as its settings cards read it, and how a card saves. Each card keeps what is
 * typed in it and sends only its own fields (see EventSettingsCard).
 */
export type EventEditorState = {
  /** The saved event's fields; null until read. */
  base: EventFormState | null;
  /** False until the event's fields are read. */
  ready: boolean;
  /**
   * What came back from Skyforms but could not be saved: the card of that form starts with it,
   * unsaved, so Kaydet tries again.
   */
  pending: EventFormState | null;
  ownerOptions: string[];
  /** The owner options' labels by Team code ("WEBLAB · Web Geliştirme"). */
  ownerLabels: Record<string, string>;
  seasons: Season[];
  privileged: boolean;
  /** The form the last refused save was about (`409 form_in_use`): its slot says where it is. */
  inUse: FormInUse | null;
  /** Owner teams or seasons that could not be read; `reloadOptions` reads them again. */
  optionsFailed: { teams: boolean; seasons: boolean };
  reloadOptions: () => Promise<void>;
  /**
   * Whether saving `values` asks to tell the Ticket holders of a new time or place; `null`
   * saves without asking.
   */
  changeNotice: (values: EventFormState) => ChangeNotice | null;
  /**
   * Saves the fields of `values` changed since the saved event (the event is then read again);
   * throws core's refusal. `notifyTicketHolders` is the answer to `changeNotice` (none: false).
   */
  save: (values: EventFormState, options?: { notifyTicketHolders: boolean }) => Promise<void>;
  /** A card says whether it holds unsaved work: leaving the page asks first, Yayınla waits. */
  markDirty: (card: string, dirty: boolean) => void;
  /** The cards that hold unsaved work, by id. */
  dirtyCards: ReadonlySet<string>;
  /** Leaves for `href`, asking first while a card holds unsaved work. */
  leave: (href: string) => void;
};

export type EventWorkspaceValue = EventPermissions & {
  event: CoreEvent;
  setEvent: (event: CoreEvent) => void;
  days: EventDay[];
  sessions: EventSession[];
  competitors: Competitor[];
  tickets: Ticket[];
  setTickets: (tickets: Ticket[]) => void;
  personById: Map<string, Person>;
  /** A failed action of the header (publish, mail, …), shown under it. */
  error: string | null;
  /** The tickets could not be read: the Katılımcılar tab says so with a retry. */
  ticketsFailed: boolean;
  /** The competitors could not be read; false for a reader core lets see none (403). */
  competitorsFailed: boolean;
  /** The event's certificate figures for its overview; null until read, or when not readable. */
  certificateSummary: CertificateSummaryRead;
  /** How many raffles the event has; null until read, or for who may not draw them. */
  raffleCount: number | null;
  /** Çekiliş says what it read or drew, so the menu lists it once there is one. */
  setRaffleCount: (count: number) => void;
  setError: (error: string | null) => void;
  /** Reads the event and everything its tabs show again. */
  reload: () => Promise<void>;
  /** Fills the event's SkyNotify list (all tickets, or only these) and opens the composer. */
  mailApplicants: (ticketIds?: string[]) => Promise<void>;
  editor: EventEditorState;
};

/** The certificate figures, and whether reading them failed. */
export type CertificateSummaryRead = { summary: CertificateEventSummary | null; failed: boolean };

const NO_SUMMARY: CertificateSummaryRead = { summary: null, failed: false };

function readCertificateSummary(eventId: string): Promise<CertificateSummaryRead> {
  return certificatesApi.summary(eventId).then(
    (summary) => ({ summary, failed: false }),
    () => ({ summary: null, failed: true }),
  );
}

/** A read's rows, and whether it was read (false: it failed and the rows are empty). */
type Settled<T> = { rows: T[]; ok: boolean };

function settled<T>(read: Promise<T[]>): Promise<Settled<T>> {
  return read.then(
    (rows) => ({ rows, ok: true }),
    () => ({ rows: [] as T[], ok: false }),
  );
}

/** The owner-team and season reads `load()` starts with the event, for `loadOptions`. */
type OptionReads = {
  teams: Promise<Settled<PublicTeam>>;
  seasons: Promise<Settled<Season>> | null;
};

const EventWorkspaceContext = createContext<EventWorkspaceValue | null>(null);

/** The open event and what its tabs share; only inside the /events/[id] layout. */
export function useEventWorkspace(): EventWorkspaceValue {
  const value = useContext(EventWorkspaceContext);
  if (!value) throw new Error('useEventWorkspace is used outside the event workspace');
  return value;
}

/**
 * Whether the reader chooses the door staff (core's Assign on the Owner team; the group rule if
 * unread): Kapı lists them, and Program, the door and the overview link there only then.
 */
export function useEditsDoorStaff(): boolean {
  const { event, canMutate, editor } = useEventWorkspace();
  const teamDecide = useTeamDecide();
  return canMutate && teamDecide(event.ownerTeam ?? '', 'event.assignDoorStaff', editor.privileged);
}

/**
 * The /events/[id] layout: loads the event once, keeps its header, tabs and edit
 * drawer, and gives each tab the data it shows.
 */
export function EventWorkspace({
  eventId: id,
  children,
}: {
  eventId: string;
  children: ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const { user } = useAuth();
  const groups = user?.groups ?? [];
  const roles = user?.roles ?? [];
  const privileged = isPrivileged(groups);
  // load() runs once per event, before core's capabilities may have arrived: it
  // reads the latest answer through this ref and waits for it to settle
  const capabilities = useCapabilities();
  const decide: TeamDecide = (ownerTeam, key, groupRule) =>
    teamDecision(capabilities, ownerTeam, key, groupRule);
  const capabilitiesRef = useRef({
    settled: false,
    state: capabilities,
    waiters: [] as Array<() => void>,
  });
  capabilitiesRef.current.settled = capabilities.status !== 'loading';
  capabilitiesRef.current.state = capabilities;
  useEffect(() => {
    if (capabilities.status === 'loading') return;
    for (const wake of capabilitiesRef.current.waiters.splice(0)) wake();
  }, [capabilities.status]);
  /** Resolves once the capabilities are in (or unreadable). */
  function capabilitiesSettled(): Promise<void> {
    if (capabilitiesRef.current.settled) return Promise.resolve();
    return new Promise((resolve) => {
      capabilitiesRef.current.waiters.push(resolve);
    });
  }
  /** core's decision for the event once the capabilities are in; `groupRule` if unreadable. */
  async function eventAllows(
    ev: Pick<CoreEvent, 'ownerTeam' | 'viewer'>,
    key: string,
    groupRule: boolean,
  ): Promise<boolean> {
    const decided = viewerDecision(ev, key);
    if (decided !== undefined) return decided;
    await capabilitiesSettled();
    return teamDecision(capabilitiesRef.current.state, ev.ownerTeam, key, groupRule);
  }
  const [event, setEvent] = useState<CoreEvent | null>(null);
  const [days, setDays] = useState<EventDay[]>([]);
  const [sessions, setSessions] = useState<EventSession[]>([]);
  const [competitors, setCompetitors] = useState<Competitor[]>([]);
  const [tickets, setTickets] = useState<Ticket[]>([]);
  // Until the tickets are read (or when the read failed) the page has no count to give
  const [ticketsLoaded, setTicketsLoaded] = useState(false);
  // Lists core did not answer: their tabs say so with a retry, not an empty list
  const [ticketsFailed, setTicketsFailed] = useState(false);
  const [competitorsFailed, setCompetitorsFailed] = useState(false);
  const [certificateSummary, setCertificateSummary] = useState<CertificateSummaryRead>(NO_SUMMARY);
  const [raffleCount, setRaffleCount] = useState<number | null>(null);
  const [optionsFailed, setOptionsFailed] = useState({ teams: false, seasons: false });
  const [people, setPeople] = useState<Person[]>([]);
  const [seasons, setSeasons] = useState<Season[]>([]);
  const [ownerOptions, setOwnerOptions] = useState<string[]>([]);
  const [ownerLabels, setOwnerLabels] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [handoffNote, setHandoffNote] = useState<string | null>(null);
  const [confirmForm, formDialog] = useConfirm();
  // The form a refused save was about, shown at its slot
  const [editInUse, setEditInUse] = useState<FormInUse | null>(null);
  const [mailing, setMailing] = useState(false);
  const [doorAccess, setDoorAccess] = useState(false);
  // The cards holding unsaved work: one question before leaving, whichever it is
  const [dirtyCards, setDirtyCards] = useState<ReadonlySet<string>>(new Set());
  const markDirty = useCallback((card: string, dirty: boolean) => {
    setDirtyCards((current) => {
      if (current.has(card) === dirty) return current;
      const next = new Set(current);
      if (dirty) next.add(card);
      else next.delete(card);
      return next;
    });
  }, []);
  const guard = useUnsavedChanges(dirtyCards.size > 0);
  const notify = useNotify();
  const rightsFor = useEventStatusRights();
  const statusActions = useEventStatusActions({
    onChanged: (next) => {
      setError(null);
      // core answers the whole Event and leaves a cleared field out (an undone cancellation's
      // reason and mail): take its answer, keeping only a media list an answer comes without
      setEvent((current) =>
        current
          ? {
              ...next,
              images: next.images ?? current.images,
              imageUrls: next.imageUrls ?? current.imageUrls,
              files: next.files ?? current.files,
              videos: next.videos ?? current.videos,
            }
          : next,
      );
    },
    onError: setError,
  });
  const copy = useEventCopy();
  // What core left out of the copy this page opened as, said once (the copy dialog keeps it)
  const [copySkipped, setCopySkipped] = useState<string[]>([]);
  useEffect(() => {
    setCopySkipped(typeof window === 'undefined' ? [] : takeCopySkipped(sessionStorage, id));
  }, [id]);
  // The saved event's fields: a card sends only what it changed since
  const [editBase, setEditBase] = useState<EventFormState | null>(null);
  // What came back from Skyforms and could not be saved yet
  const [pending, setPending] = useState<EventFormState | null>(null);

  async function load() {
    // Reads that need nothing from the event start with it: one round instead of one each
    const doorRead = ticketsApi.listDoorEvents().catch(() => []);
    const programRead = eventDaysApi.listByEvent(id).then(async (dayRows) => ({
      dayRows,
      sessionRows: (
        await Promise.all(dayRows.map((day) => eventDaysApi.listSessions(day.id)))
      ).flat(),
    }));
    // Awaited once the event is read: its failure then fails the load, as before
    programRead.catch(() => undefined);
    // 403 says the reader has none to see, not that the read failed
    const competitorsRead = settled(
      competitorsApi.listByEvent(id).catch((err: unknown) => {
        if (err instanceof ProblemError && err.status === 403) return [];
        throw err;
      }),
    );
    // YK and ADMIN read every event's certificates: their figures start with the event
    const summaryFirst = privileged ? readCertificateSummary(id) : null;
    const optionsRead: OptionReads = {
      teams: settled(teamsApi.ownerTeams()),
      seasons: privileged ? settled(seasonsApi.list()) : null,
    };
    try {
      const ev = await eventsApi.get(id);
      const loaded = formStateFromEvent(ev);
      const returned =
        typeof window === 'undefined'
          ? null
          : formHandoffFromSearch(new URLSearchParams(window.location.search));
      // A Session's feedback form comes back to its Session, not to the Event's editor
      const sessionReturn =
        returned && sessionIdOfFeedbackSlot(returned.formSlot) ? returned : null;
      const handoff = sessionReturn ? null : returned;
      const nextForm = restoreEventEditor(
        typeof window === 'undefined' ? null : sessionStorage,
        typeof window === 'undefined' ? `/events/${id}` : window.location.href,
        loaded,
        handoff,
      );
      setEvent(ev);
      // Started now, read below: a reader who may not list them gets none, a refused read says so
      let ticketsRead = false;
      let ticketsRefused = false;
      const ticketsReadAll = eventAllows(
        ev,
        'ticket.read',
        canListEventTickets(groups, ev.ownerTeam, roles),
      ).then((allowed) =>
        allowed
          ? ticketsApi
              .listByEvent(id)
              .then((rows) => {
                ticketsRead = true;
                return rows;
              })
              .catch(() => {
                ticketsRefused = true;
                return [] as Ticket[];
              })
          : [],
      );
      // Anyone else once the event names its team, beside the tickets; not awaited by the load
      void (
        summaryFirst ??
        eventAllows(
          ev,
          'certificate.read',
          canUseCertificateWorkspace(groups, roles, ev.ownerTeam),
        ).then((allowed) => (allowed ? readCertificateSummary(id) : NO_SUMMARY))
      ).then(setCertificateSummary);
      // Çekiliş takes a place in the menu once the event has a raffle; not awaited by the load
      void Promise.all([
        eventAllows(ev, 'event.update', canWriteEvent(groups, ev.ownerTeam, 'update')),
        eventAllows(ev, 'ticket.assign', canAssignEventTicket(groups, ev.ownerTeam)),
      ])
        .then(([edits, assigns]) => (edits || assigns ? rafflesApi.list(id) : null))
        .then((rows) => {
          if (rows) setRaffleCount(rows.length);
        })
        .catch(() => undefined);
      const doorEvents = await doorRead;
      setDoorAccess(doorEvents.some((doorEvent) => doorEvent.id === ev.id));
      setEditBase(handoff ? loaded : nextForm);
      setError(null);
      if (
        typeof window !== 'undefined' &&
        formReturnRefused(new URLSearchParams(window.location.search))
      ) {
        dropFormReturn();
        setError(FORM_RETURN_REFUSED);
      }
      // A DK member who comes back from Skyforms gets no editor: the save would be refused
      if (
        handoff &&
        (await eventAllows(ev, 'event.update', canWriteEvent(groups, ev.ownerTeam, 'update')))
      ) {
        // Skyforms comes back to the event; the page of the form's card shows what was linked
        const formPage =
          handoff.formSlot === FEEDBACK_SLOT_KEY
            ? withCard(eventTabHref(ev.id, 'emails'), EVENT_CARDS.feedback)
            : withCard(eventRegistrationSettingsHref(ev.id), EVENT_CARDS.registrationForm);
        const link = async () => {
          try {
            // The return from Skyforms changed the form fields alone
            await saveEventWithSeason(nextForm, ev.id, loaded, { notifyTicketHolders: false });
            router.replace(formPage);
            const saved = await eventsApi.get(id);
            setEvent(saved);
            setEditBase({
              ...formStateFromEvent(saved),
              formUrl: saved.formUrl ?? nextForm.formUrl,
              formAlias: saved.formAlias ?? nextForm.formAlias,
              extraFormUrls: saved.extraFormUrls ?? nextForm.extraFormUrls,
              coverImageId: saved.coverImageId ?? nextForm.coverImageId,
            });
            clearEventDraft(sessionStorage, window.location.href);
            setHandoffNote('Form bağlandı.');
          } catch (err) {
            // The card starts with the form, unsaved: its Kaydet tries again
            setPending(nextForm);
            setError(coreProblemMessage(err, 'Form adresi kaydedilemedi'));
            setEditInUse(formInUseOf(err));
            router.replace(formPage);
          }
        };
        const feedback = handoff.formSlot === FEEDBACK_SLOT_KEY;
        const slot = feedback
          ? loaded.feedbackSlot
          : loaded.formSlots?.find((row) => row.key === handoff.formSlot);
        if (replacesForm(slot?.url, handoff.formUrl)) {
          askToReplaceForm(
            feedback
              ? 'Geri bildirim formu değişsin mi?'
              : handoff.formSlot === APPLY_SLOT_KEY
                ? 'Başvuru formu değişsin mi?'
                : `"${slot?.label}" formu değişsin mi?`,
            link,
          );
        } else {
          await link();
        }
      }
      const { dayRows, sessionRows } = await programRead;
      setDays(dayRows);
      setSessions(sessionRows);
      if (sessionReturn) await linkReturnedSessionForm(ev, sessionRows, sessionReturn);
      const competitors = await competitorsRead;
      const competitorRows = competitors.rows;
      setCompetitors(competitorRows);
      setCompetitorsFailed(!competitors.ok);
      const ticketRows = await ticketsReadAll;
      setTickets(ticketRows);
      setTicketsLoaded(ticketsRead);
      setTicketsFailed(ticketsRefused);
      // Tickets carry their owner; only competitors without a ticket are looked up by id.
      const ticketPeople = ticketOwnerPeople(ticketRows);
      const knownPeople = privileged
        ? await lookupPeople(
            competitorRows.map((row) => row.userId),
            ticketPeople,
          )
        : ticketPeople;
      setPeople([...knownPeople.values()]);
      await loadOptions(ev, optionsRead);
    } catch (err) {
      setError(
        coreProblemMessage(err, 'Etkinlik yüklenemedi', {
          404: 'Etkinlik bulunamadı; silinmiş olabilir.',
        }),
      );
    }
  }

  /**
   * The edit page's choices: owner teams and seasons; a failed read is said at its field. `load()`
   * passes the reads it started with the event; "Yeniden dene" reads them again.
   */
  async function loadOptions(ev: CoreEvent, started?: OptionReads) {
    const reads: OptionReads = started ?? {
      teams: settled(teamsApi.ownerTeams()),
      seasons: privileged ? settled(seasonsApi.list()) : null,
    };
    // Every Team, listed on the sites or not; no Leader or management group
    const { rows: teams, ok: teamsRead } = await reads.teams;
    setOwnerLabels(teamOptionLabels(teams));
    // core's LEADER teams (a Sub-team led from above included), always with the event's own
    await capabilitiesSettled();
    const leaderTeams = leaderTeamsOf(capabilitiesRef.current.state, groups);
    setOwnerOptions(
      privileged
        ? [...new Set([...teams.map((t) => t.team), ...leaderTeams, ev.ownerTeam])]
        : leaderTeams.length
          ? [...new Set([...leaderTeams, ev.ownerTeam])]
          : [ev.ownerTeam],
    );
    let seasonsRead = true;
    if (reads.seasons) {
      const seasons = await reads.seasons;
      seasonsRead = seasons.ok;
      setSeasons(seasons.rows);
    }
    setOptionsFailed({ teams: privileged && !teamsRead, seasons: !seasonsRead });
  }

  /** The form Skyforms sent back leaves the address: a reload would not try it again. */
  function dropFormReturn() {
    const url = new URL(window.location.href);
    url.searchParams.delete('formUrl');
    url.searchParams.delete('formSlot');
    window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
  }

  /** A link may bring a form nobody here chose: another one's place is taken only after a yes. */
  function askToReplaceForm(title: string, link: () => Promise<void>) {
    confirmForm({
      title,
      description: 'Bağlı form kaldırılır, yerine bağlantıdaki form gelir.',
      actionLabel: 'Formu değiştir',
      onConfirm: link,
      onCancel: dropFormReturn,
    });
  }

  /**
   * Back from Skyforms with a Session's feedback form: it is saved on the
   * Session with its short link, and the Program tab opens.
   */
  async function linkReturnedSessionForm(
    ev: CoreEvent,
    rows: EventSession[],
    back: { formUrl: string; formSlot: string },
  ) {
    const sessionId = sessionIdOfFeedbackSlot(back.formSlot);
    const session = rows.find((row) => row.id === sessionId);
    const refused = !session
      ? 'Oturum bulunamadı; form bağlanmadı.'
      : !(await eventAllows(ev, 'event.update', canWriteEvent(groups, ev.ownerTeam, 'update')))
        ? 'Bu oturumu düzenleme yetkin yok; form bağlanmadı.'
        : null;
    if (!session || refused) {
      dropFormReturn();
      setError(refused);
      return;
    }
    const link = async () => {
      try {
        await linkSessionFeedbackForm(ev, session, back.formUrl, {
          create: (body) => urlsApi.create(body),
          update: (sessionId, body) => sessionsApi.update(sessionId, body),
        });
        const fresh = await eventDaysApi.listSessions(session.eventDayId);
        setSessions(rows.map((row) => fresh.find((next) => next.id === row.id) ?? row));
        notify.success('Geri bildirim formu oturuma bağlandı');
        router.replace(`/events/${encodeURIComponent(ev.id)}/program`);
      } catch (err) {
        setError(coreProblemMessage(err, 'Oturumun geri bildirim formu kaydedilemedi'));
      }
    };
    if (replacesForm(session.feedbackFormUrl, back.formUrl)) {
      askToReplaceForm(`"${session.title}" oturumunun geri bildirim formu değişsin mi?`, link);
    } else {
      await link();
    }
  }

  useEffect(() => {
    void load();
  }, [id]);

  // Links from before the tabs pointed at sections of one page (/events/[id]#program)
  useEffect(() => {
    if (eventTabFromPath(pathname ?? '') !== 'overview') return;
    const target = legacyEventAnchorHref(id, window.location.hash);
    if (target) router.replace(target);
  }, [id, pathname]);

  const personById = useMemo(() => new Map(people.map((person) => [person.id, person])), [people]);
  useChromeCrumbName(`/events/${id}`, event?.name);

  if (error && !event) {
    return <StateCard title={error} tone="danger" />;
  }
  if (!event) return <PageSkeleton variant="workspace" />;

  const current = event;
  // core's capabilities decide; the group rule stands in only when they cannot be read
  const readable = eventPermissions(groups, roles, event, doorAccess);
  const can = withEventStatus(
    withTeamCapabilities(readable, event.ownerTeam, decide, doorAccess, event.viewer),
    event,
  );
  // Status actions follow core's capabilities for the Owner team alone (DK: none)
  const rights = rightsFor(event);
  const offers = eventStatusActions(event);
  const status = eventDisplayStatus(event);
  const formId = event.formUrl ? skyformsFormId(event.formUrl) : null;
  const closeFormHref =
    formId && rights.canUpdate
      ? skyformsEditHref(
          formsAdminOrigin(),
          formId,
          typeof window !== 'undefined' ? window.location.href : '',
        )
      : null;
  // None while the tickets are not read: the cancel dialog then reads the count itself
  const ticketCount = can.canTickets && ticketsLoaded ? tickets.length : undefined;
  const menuItems = [
    copy.canCopy(event) ? (
      <MenuItem key="copy" icon={Copy} onClick={() => copy.askCopy(event)}>
        Kopyala…
      </MenuItem>
    ) : null,
    rights.canUpdate && offers.unpublish ? (
      <MenuItem
        key="unpublish"
        icon={FileEdit}
        disabled={Boolean(ticketCount)}
        onClick={() => void statusActions.unpublish(event)}
      >
        Taslağa al
        {ticketCount ? (
          <span className="text-subtle-foreground ml-auto pl-3 text-[13px]/5">
            {ticketCount} kayıt var
          </span>
        ) : null}
      </MenuItem>
    ) : null,
    rights.canUpdate && offers.registration ? (
      <MenuItem
        key="registration"
        icon={event.registrationClosed ? DoorOpen : DoorClosed}
        onClick={() => void statusActions.setRegistrationClosed(event, !event.registrationClosed)}
      >
        {event.registrationClosed ? 'Kayıtları aç' : 'Kayıtları kapat'}
      </MenuItem>
    ) : null,
    rights.canUpdate && offers.cancel ? (
      <MenuItem
        key="cancel"
        icon={Ban}
        destructive
        onClick={() => void statusActions.askCancel(event, ticketCount)}
      >
        İptal et…
      </MenuItem>
    ) : null,
    rights.canUpdate && offers.uncancel ? (
      <MenuItem key="uncancel" icon={RotateCcw} onClick={() => statusActions.askUncancel(event)}>
        İptali geri al…
      </MenuItem>
    ) : null,
    rights.canDelete && offers.delete ? (
      <MenuItem
        key="delete"
        icon={Trash2}
        destructive
        onClick={() =>
          statusActions.askDelete(event, {
            onDeleted: () => router.push('/events'),
            onRestored: (restored) => router.push(`/events/${encodeURIComponent(restored.id)}`),
          })
        }
      >
        Sil…
      </MenuItem>
    ) : null,
    rights.canArchive && offers.archive ? (
      <MenuItem
        key="archive"
        icon={Archive}
        destructive
        onClick={() =>
          void statusActions.askArchive(event, {
            holders: ticketCount,
            onDeleted: () => router.push('/events'),
            onRestored: (restored) => router.push(`/events/${encodeURIComponent(restored.id)}`),
          })
        }
      >
        Arşivle…
      </MenuItem>
    ) : null,
  ].filter(Boolean);
  async function mailApplicants(ticketIds?: string[]) {
    setMailing(true);
    try {
      const unopened = await openEventMail(current.id, (eventId) =>
        eventsApi.syncMailList(eventId, ticketIds),
      );
      if (unopened) notify.unopenedTab("SkyNotify'da aç", unopened);
    } catch (err) {
      setError(coreProblemMessage(err, 'E-posta listesi hazırlanamadı'));
    } finally {
      setMailing(false);
    }
  }

  const editor: EventEditorState = {
    base: editBase,
    ready: editBase !== null,
    pending,
    ownerOptions,
    ownerLabels,
    seasons,
    privileged,
    inUse: editInUse,
    optionsFailed,
    reloadOptions: () => loadOptions(current),
    changeNotice: (values) => (editBase ? changeNoticeFor(current, values, editBase) : null),
    save: async (values, options) => {
      setEditInUse(null);
      try {
        // Always said: core tells the holders of a new time or place when the body is silent
        await saveEventWithSeason(values, current.id, editBase ?? undefined, {
          notifyTicketHolders: options?.notifyTicketHolders ?? false,
        });
      } catch (err) {
        setEditInUse(formInUseOf(err));
        throw err;
      }
      if (typeof window !== 'undefined') clearEventDraft(sessionStorage, window.location.href);
      // The card shows what it saved until the event is read again
      setEditBase(values);
      setPending(null);
      void load();
    },
    markDirty,
    dirtyCards,
    leave: guard.leave,
  };

  const workspace: EventWorkspaceValue = {
    ...can,
    event,
    setEvent,
    days,
    sessions,
    competitors,
    tickets,
    setTickets,
    personById,
    error,
    setError,
    ticketsFailed,
    competitorsFailed,
    certificateSummary,
    raffleCount,
    setRaffleCount,
    reload: load,
    mailApplicants,
    editor,
  };
  // Publishing while a card holds unsaved work would publish the saved event, not what is typed
  const unsavedEdit = dirtyCards.size > 0;

  // Dosyalar and Çekiliş take a place in the menu once used; Ayarlar › Özellikler opens them
  const openTab = eventTabFromPath(pathname ?? '');
  const files = eventFileCount(event);
  const pages = {
    participants: can.canTickets,
    // ADMIN, YK and DK read the competitions of every Event; who manages them, its own
    competition: showsCompetitionTab(
      can.canCompetitors || privileged,
      competitors.length,
      competitorsFailed,
    ),
    door: can.canDesk,
    // Kapı: its layout and staff for who edits the event, its scanning and QR for the door
    // Its counts (who wrote what, the entries day by day) for who reads the tickets too (DK)
    checkin: can.canDesk || can.canMutate || can.canTickets,
    certificates: can.canCertificates,
    content: files > 0 || (can.canMutate && openTab === 'content'),
    raffles: (can.canMutate || can.canAssign) && ((raffleCount ?? 0) > 0 || openTab === 'raffles'),
    settings: can.canMutate,
    // YK, ADMIN and DK read every event: DK sees its feedback form there, without its switches
    emails: can.canMutate || privileged,
    counts: {
      participants: can.canTickets && ticketsLoaded ? tickets.length : undefined,
      program: sessions.length || undefined,
      competition: competitors.length || undefined,
      content: files || undefined,
      raffles: raffleCount || undefined,
    },
  };

  return (
    <EventWorkspaceContext.Provider value={workspace}>
      <EventShell
        event={event}
        coverSrc={event.coverImageUrl ? publicMediaUrl(event.coverImageUrl) : undefined}
        page={eventPageFromPath(pathname ?? '') ?? { kind: 'tab', tab: 'overview' }}
        listPage={eventListPage(pathname ?? '')}
        pages={pages}
        registrations={can.canTickets ? tickets.length : undefined}
        publish={
          rights.canUpdate && offers.publish ? (
            <SaveButton
              type="button"
              size="sm"
              disabled={unsavedEdit}
              title={unsavedEdit ? 'Önce kaydet' : undefined}
              onClick={() =>
                void statusActions.publish(
                  event,
                  can.canTickets && ticketsLoaded ? tickets : undefined,
                  personById,
                )
              }
            >
              Yayınla
            </SaveButton>
          ) : null
        }
        // core sends the list's mail for who edits the event or assigns its tickets, not DK
        onMail={
          can.canTickets && (can.canMutate || can.canAssign)
            ? () => void mailApplicants()
            : undefined
        }
        mailing={mailing}
        menuItems={menuItems}
        notices={
          <>
            {status === 'cancelled' ? (
              <Notice
                tone="danger"
                title={
                  cancelledOn(event.cancelledAt)
                    ? `${cancelledOn(event.cancelledAt)} tarihinde iptal edildi.`
                    : 'İptal edildi.'
                }
                action={
                  rights.canUpdate || closeFormHref ? (
                    <div className="flex flex-wrap items-center gap-2">
                      {rights.canUpdate ? (
                        <Button
                          className={BUTTON_TEXT}
                          size="sm"
                          onClick={() => statusActions.askUncancel(event)}
                        >
                          İptali geri al
                        </Button>
                      ) : null}
                      {closeFormHref ? (
                        <a
                          href={closeFormHref}
                          className="text-skylab-300 text-[13px]/5 hover:underline"
                        >
                          Formu kapat
                        </a>
                      ) : null}
                    </div>
                  ) : undefined
                }
              >
                {event.cancelReason || undefined}
              </Notice>
            ) : null}
            {copySkipped.length ? (
              <Notice tone="warning" onDismiss={() => setCopySkipped([])}>
                {copySkippedLines(copySkipped).map((line) => (
                  <p key={line}>{line}</p>
                ))}
              </Notice>
            ) : null}
            {error ? (
              <Notice tone="danger" onDismiss={() => setError(null)}>
                {error}
              </Notice>
            ) : null}
            {handoffNote ? <p className="text-skylab-300 text-sm">{handoffNote}</p> : null}
          </>
        }
      >
        {children}
      </EventShell>
      {statusActions.dialog}
      {copy.dialog}
      {guard.dialog}
      {formDialog}
    </EventWorkspaceContext.Provider>
  );
}
