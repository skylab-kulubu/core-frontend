'use client';

import {
  ActiveFilters,
  DataListTitle,
  FilterButton,
  MenuItem,
  MenuLinkItem,
  MenuSeparator,
  Popover,
  PopoverContent,
  PopoverTrigger,
  cn,
  type DataListColumn,
} from '@skylab-kulubu/skylcn-ui';
import {
  Ban,
  CheckCircle2,
  ChevronsUp,
  Gift,
  Mail,
  MessageSquare,
  Plus,
  RefreshCw,
  RotateCcw,
  Send,
  Upload,
} from 'lucide-react';
import Link from 'next/link';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Avatar } from '@/components/chrome/Avatar';
import { ColumnPicker, useColumnChoice, type ColumnChoice } from '@/components/chrome/ColumnPicker';
import { DataList } from '@/components/chrome/DataList';
import { Drawer } from '@/components/chrome/Drawer';
import {
  ClearFiltersButton,
  ListBody,
  ListFooter,
  RowMenu,
  SelectionBar,
  selectionColumn,
  useListFitsScreen,
  useRowSelection,
} from '@/components/chrome/ListPage';
import { ListToolbar } from '@/components/chrome/ListToolbar';
import { LoadError } from '@/components/chrome/LoadError';
import { Command, CommandBar, CommandMenu } from '@/components/chrome/object-page/CommandBar';
import { Select } from '@/components/chrome/Select';
import { StatusChip } from '@/components/chrome/StatusChip';
import type { Person } from '@/lib/api/identity';
import type { Ticket } from '@/lib/api/tickets';
import { waitedFor, waitlistOrder, waitlistPlaces } from '@/lib/capacity';
import { coreProblemMessage } from '@/lib/core-problems';
import {
  defaultDoorSessionId,
  doorSessionLabel,
  doorSessionTiming,
  type DoorSession,
} from '@/lib/door-check-in';
import { emptyListCopy } from '@/lib/list-query';
import {
  formatEntry,
  inRosterView,
  lastCheckInAt,
  rosterViewCounts,
  type RosterView,
} from '@/lib/roster-insights';
import { ticketTypeStatus } from '@/lib/status-chip';
import {
  filterApplicantRoster,
  isTicketCancelled,
  ticketMailRecipients,
  ticketRosterRow,
  type TicketMailRecipient,
  type TicketSourceEvent,
} from '@/lib/tickets-ui';
import { useConfirm } from '@/lib/ui/use-confirm';
import { TEXT_SECONDARY } from '@/lib/ui/type-scale';
import {
  PARTICIPANT_VIEW_PARAM,
  PARTICIPANT_VIEW_SLUGS,
  type ParticipantView,
} from '@/lib/participant-views';
import type { RespondentView } from './RespondentList';
import { cancelShut, EVENT_OVER } from './ticket-cancel';
import { enteredEverySession, TicketPanel } from './TicketPanel';

const PAGE_SIZE = 20;
const SORTS = {
  newest: 'Yeni kayıt önce',
  oldest: 'Eski kayıt önce',
  name: 'Ada göre',
  checkIn: 'Son giriş önce',
} as const;
type Sort = keyof typeof SORTS;

/**
 * The views of the active tickets, and the waiting list and the cancelled ones core lists
 * apart (`?status=waitlisted`, `?status=cancelled`), and the form answers with no Ticket yet
 * (core docs/form-respondents.md).
 */
type ListView = ParticipantView;

/** The views over the list, with their counts (as Forms' answers): the ones used every day. */
const PILL_VIEWS: readonly { value: RosterView; label: string }[] = [
  { value: 'all', label: 'Tümü' },
  { value: 'checked-in', label: 'Girdi' },
  { value: 'waiting', label: 'Gelmedi' },
  { value: 'guest', label: 'Misafir' },
  { value: 'unsent', label: 'Bilet gitmedi' },
];
/** The others, behind the filter button with the sort. */
const MORE_VIEWS: readonly { value: ListView; label: string; dot?: string; wide?: boolean }[] = [
  { value: 'member', label: 'Hesabıyla' },
  { value: 'waitlisted', label: 'Bekleme listesi', dot: 'bg-warning' },
  { value: 'cancelled', label: 'İptal edilenler', dot: 'bg-destructive' },
  { value: 'unticketed', label: 'Bileti yok', dot: 'bg-warning' },
  { value: 'formsPending', label: 'Forms’ta onay bekliyor', dot: 'bg-warning', wide: true },
];
const VIEW_LABELS = Object.fromEntries(
  [...PILL_VIEWS, ...MORE_VIEWS].map((view) => [view.value, view.label]),
) as Record<ListView, string>;
const RESTORED_VIEWS = new Set<string>([
  ...PILL_VIEWS.map((view) => view.value),
  'member',
] satisfies string[]);
type Saved = { query?: string; view?: ListView; sort?: Sort; page?: number };

/** The list's columns: who and where they stand always; the rest by the reader's choice. */
const COLUMNS: readonly ColumnChoice[] = [
  { id: 'person', label: 'Kişi', fixed: true },
  { id: 'type', label: 'Tür' },
  { id: 'state', label: 'Durum', fixed: true },
  { id: 'created', label: 'Kayıt' },
  { id: 'code', label: 'Bilet kodu', hidden: true },
  { id: 'source', label: 'Kaynak', hidden: true },
];

export type ParticipantRosterProps = {
  eventId: string;
  /** The active tickets. */
  tickets: Ticket[];
  /** The cancelled tickets; absent while unread or when they cannot be read. */
  cancelledTickets?: Ticket[];
  /** The waiting list; absent while unread or when it cannot be read. */
  waitlistedTickets?: Ticket[];
  /** The Event's capacity, 0 for none. */
  capacity?: number;
  people: Map<string, Person>;
  event?: TicketSourceEvent | null;
  sessions: readonly DoorSession[];
  failed?: boolean;
  onRetry?: () => void | Promise<unknown>;
  openTicket: Ticket | null;
  onOpenTicket: (ticket: Ticket | null) => void;
  onAddParticipant?: () => void;
  /** "İçe aktar": a list from another form turned into tickets (core docs/attendee-import.md). */
  onImport?: () => void;
  /** The messages to the ticket holders: written ("Mesaj gönder") or only read ("Mesajlar"). */
  messages?: { label: string; onOpen: () => void };
  /** "Çekiliş": the Event's raffles, for who edits the Event or assigns its Tickets. */
  raffleHref?: string;
  /** Mails the chosen (or shown) registrations; none for who may not mail them (DK): no boxes either. */
  onMail?: (recipients: TicketMailRecipient[]) => void;
  /** Writes the entry; a refusal comes back as its text and is said in the question. */
  onMarkAttended?: (ticket: Ticket, sessionId: string) => Promise<string | null>;
  onResend?: (ticket: Ticket) => void;
  onRenew?: (ticket: Ticket) => void;
  /** "Bileti iptal et": only for who may edit the event. */
  onCancel?: (ticket: Ticket) => void;
  /** "Geri al" on a cancelled ticket. */
  onRestore?: (ticket: Ticket) => void;
  /** "Öne al" on a waitlisted ticket; who may cancel may promote. */
  onPromote?: (ticket: Ticket) => void;
  /** The event is over: cancel and Geri al are shown but shut (core `event_ended`). */
  eventEnded?: boolean;
  /** The page's confirm dialog: inside the drawer while one is open, so it sits above it. */
  dialogs: ReactNode;
  /**
   * The Unticketed respondents' counts; absent for a core without them. `failed`: unread now,
   * the views stay so their list can say so and read again.
   */
  respondentCounts?: { unticketed: number; formsPending: number; failed?: boolean };
  /** Their list, in place of the Tickets', for the two respondent views. */
  renderRespondents?: (view: RespondentView, query: string) => ReactNode;
  /** "İndir" in the command bar (ExportMenu): the rows the list shows, in its order, and whether narrowed. */
  renderExport?: (shown: { ticketIds: string[]; filtered: boolean }) => ReactNode;
  /** The view the address names (`?gorunum=girdi`): a link opens the list on it. */
  linkedView?: ParticipantView | null;
};

/** Thrown out of the entry question so it says core's refusal in place. */
class EntryRefused extends Error {}

/**
 * The Katılımcılar list, in Forms' answers' design: one command bar (Katılımcı ekle, İndir,
 * Diğer) with the capacity in one line, the search, the views with their counts and the
 * filter button, the list with its columns, and the registration in a drawer beside it.
 */
export function ParticipantRoster({
  eventId,
  tickets,
  cancelledTickets,
  waitlistedTickets,
  capacity = 0,
  people,
  event,
  sessions,
  failed,
  onRetry,
  openTicket,
  onOpenTicket,
  onAddParticipant,
  onImport,
  messages,
  raffleHref,
  onMail,
  onMarkAttended,
  onResend,
  onRenew,
  onCancel,
  onRestore,
  onPromote,
  eventEnded = false,
  dialogs,
  respondentCounts,
  renderRespondents,
  renderExport,
  linkedView = null,
}: ParticipantRosterProps) {
  const fits = useListFitsScreen();
  const [query, setQuery] = useState('');
  const [view, setView] = useState<ListView>('all');
  const [sort, setSort] = useState<Sort>('newest');
  const [page, setPage] = useState(1);
  const [restored, setRestored] = useState('');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [ask, entryDialog] = useConfirm();
  const storageKey = `skylab.admin.roster.${eventId}`;
  const selection = useRowSelection(`${storageKey}|${view}`);
  const columnChoice = useColumnChoice('skylab.admin.roster.columns', COLUMNS);

  // The list is where it was left when the reader comes back to the tab
  useEffect(() => {
    try {
      const saved = JSON.parse(window.sessionStorage.getItem(storageKey) || '{}') as Saved;
      setQuery(typeof saved.query === 'string' ? saved.query : '');
      // The lists apart are never where a return lands: the active tickets are the default
      setView(saved.view && RESTORED_VIEWS.has(saved.view) ? saved.view : 'all');
      setSort(saved.sort && saved.sort in SORTS ? saved.sort : 'newest');
      setPage(typeof saved.page === 'number' && saved.page > 0 ? saved.page : 1);
    } catch {
      window.sessionStorage.removeItem(storageKey);
    }
    setRestored(storageKey);
  }, [storageKey]);

  // A link that names a view opens the list on it, the whole of it; the reader's own pick is
  // written back to the address, so it already matches and changes nothing here
  useEffect(() => {
    if (restored !== storageKey || !linkedView || linkedView === view) return;
    setView(linkedView);
    setQuery('');
    setPage(1);
  }, [linkedView, restored, storageKey]);

  useEffect(() => {
    if (restored !== storageKey) return;
    try {
      window.sessionStorage.setItem(storageKey, JSON.stringify({ query, view, sort, page }));
    } catch {
      // A full or blocked storage only loses the place in the list
    }
  }, [restored, storageKey, query, view, sort, page]);

  const searched = useMemo(
    () =>
      filterApplicantRoster(tickets, people, { query, ticketType: 'all', status: 'all' }, event),
    [tickets, people, query, event],
  );
  const searchedCancelled = useMemo(
    () =>
      filterApplicantRoster(
        cancelledTickets ?? [],
        people,
        { query, ticketType: 'all', status: 'all' },
        event,
      ),
    [cancelledTickets, people, query, event],
  );
  const searchedWaitlisted = useMemo(
    () =>
      filterApplicantRoster(
        waitlistedTickets ?? [],
        people,
        { query, ticketType: 'all', status: 'all' },
        event,
      ),
    [waitlistedTickets, people, query, event],
  );
  // The place in the list is the whole list's, not the search's
  const places = useMemo(() => waitlistPlaces(waitlistedTickets ?? []), [waitlistedTickets]);
  const cancelledView = view === 'cancelled';
  const waitlistView = view === 'waitlisted';
  const respondentView = view === 'unticketed' || view === 'formsPending';
  const apartView = cancelledView || waitlistView || respondentView;
  const counts = rosterViewCounts(searched);
  const unticketed = respondentCounts?.unticketed ?? 0;
  const formsPending = respondentCounts?.formsPending ?? 0;
  const moreCounts: Record<string, number | undefined> = {
    member: counts.member,
    waitlisted: searchedWaitlisted.length,
    cancelled: searchedCancelled.length,
    unticketed: respondentCounts?.failed ? undefined : unticketed,
    formsPending: respondentCounts?.failed ? undefined : formsPending,
  };
  // A view behind the button is offered while it holds someone, or is open
  const moreViews = MORE_VIEWS.filter((option) => {
    if (option.value === view) return true;
    if (option.value === 'unticketed' || option.value === 'formsPending') {
      return Boolean(
        respondentCounts && (respondentCounts.failed || (moreCounts[option.value] ?? 0) > 0),
      );
    }
    return (moreCounts[option.value] ?? 0) > 0;
  });

  // Work waiting on someone stays in sight: the respondent views with anyone in them are pills too
  const pillViews: { value: ListView; label: string; count?: number }[] = [
    ...PILL_VIEWS.filter(
      (option) => option.value === 'all' || counts[option.value] > 0 || option.value === view,
    ).map((option) => ({ ...option, count: counts[option.value] })),
    ...MORE_VIEWS.filter(
      (option) =>
        (option.value === 'unticketed' || option.value === 'formsPending') &&
        respondentCounts &&
        !respondentCounts.failed &&
        ((moreCounts[option.value] ?? 0) > 0 || option.value === view),
    ).map((option) => ({
      value: option.value,
      label: option.label,
      count: moreCounts[option.value],
    })),
  ];
  const inPills = pillViews.some((option) => option.value === view);

  const rows = useMemo(() => {
    if (view === 'unticketed' || view === 'formsPending') return [];
    // The waiting list is served in its own order
    if (view === 'waitlisted') return waitlistOrder(searchedWaitlisted);
    const kept =
      view === 'cancelled'
        ? searchedCancelled
        : searched.filter((ticket) => inRosterView(ticket, view));
    const name = (ticket: Ticket) => ticketRosterRow(ticket, people, event).name;
    const at = (iso: string | null | undefined) => (iso ? Date.parse(iso) || 0 : 0);
    return [...kept].sort((left, right) => {
      if (sort === 'name') return name(left).localeCompare(name(right), 'tr');
      if (sort === 'checkIn') return at(lastCheckInAt(right)) - at(lastCheckInAt(left));
      const order = at(left.createdAt) - at(right.createdAt);
      return sort === 'oldest' ? order : -order;
    });
  }, [searched, searchedCancelled, searchedWaitlisted, view, sort, people, event]);
  const totalPages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const slice = rows.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);
  const filtered = Boolean(query.trim()) || view !== 'all';
  const sortable = !waitlistView && !respondentView;

  function pickView(next: ListView) {
    setView(next);
    setPage(1);
    setViewParam(next);
  }

  function clearFilters() {
    setQuery('');
    setSort('newest');
    pickView('all');
  }

  /** The chosen ones, or with none chosen everyone the list shows now. */
  function mailChosen() {
    if (!onMail) return;
    const chosen = selection.count ? tickets.filter((row) => selection.selected.has(row.id)) : rows;
    onMail(ticketMailRecipients(chosen, people));
  }

  /** "Girdi işaretle": the session is asked here, the running one chosen for the reader. */
  function askEntry(ticket: Ticket) {
    if (!onMarkAttended) return;
    const entered = new Set((ticket.checkIns ?? []).map((entry) => entry.sessionId));
    const open = sessions.filter((session) => !session.cancelled && !entered.has(session.id));
    const running = defaultDoorSessionId(sessions);
    // The running session, or the only one left: its note says when it is not running now
    const preferred =
      running && open.some((session) => session.id === running)
        ? running
        : open.length === 1
          ? open[0].id
          : '';
    const choice = { current: preferred };
    ask({
      title: `${ticketRosterRow(ticket, people, event).name} girdi olarak işaretlensin mi?`,
      content: (
        <EntrySessionField
          sessions={sessions}
          entered={entered}
          initial={choice.current}
          onChange={(id) => (choice.current = id)}
        />
      ),
      actionLabel: 'Girdi işaretle',
      destructive: false,
      failure: (err) =>
        err instanceof EntryRefused ? err.message : coreProblemMessage(err, 'Giriş yazılamadı'),
      onConfirm: async () => {
        if (!choice.current) throw new EntryRefused('Önce oturumu seç.');
        const refused = await onMarkAttended(ticket, choice.current);
        if (refused) throw new EntryRefused(refused);
      },
    });
  }

  const emptyMessage = emptyListCopy({
    none: cancelledView
      ? 'İptal edilen bilet yok'
      : waitlistView
        ? 'Bekleyen yok'
        : 'Henüz kayıt yok',
    noneMatch: 'Eşleşen kayıt yok',
    query,
    filtered,
  });

  const moreItems = [
    ...(onImport
      ? [
          <MenuItem key="import" icon={Upload} onClick={onImport}>
            İçe aktar
          </MenuItem>,
        ]
      : []),
    ...(apartView || !onMail
      ? []
      : [
          <MenuItem key="mail" icon={Mail} onClick={mailChosen}>
            Bu listeye e-posta gönder
          </MenuItem>,
        ]),
    ...(raffleHref
      ? [
          <MenuLinkItem key="raffle" icon={Gift} render={<Link href={raffleHref} />}>
            Çekiliş
          </MenuLinkItem>,
        ]
      : []),
  ];

  const commands =
    selection.count && onMail ? (
      <SelectionBar count={selection.count} onClear={selection.clear}>
        <Command icon={Mail} label="Seçilenlere e-posta gönder" onClick={mailChosen} />
      </SelectionBar>
    ) : (
      <CommandBar label="Katılımcı komutları">
        {onAddParticipant ? (
          <Command icon={Plus} label="Katılımcı ekle" primary onClick={onAddParticipant} />
        ) : null}
        {messages ? (
          <Command icon={MessageSquare} label={messages.label} onClick={messages.onOpen} />
        ) : null}
        {renderExport?.({ ticketIds: rows.map((row) => row.id), filtered })}
        <CommandMenu items={moreItems} name="Diğer katılımcı eylemleri" />
      </CommandBar>
    );
  const capacityLine =
    selection.count && onMail ? null : (
      <CapacityLine
        active={tickets.length}
        capacity={capacity}
        waitlisted={waitlistedTickets?.length ?? 0}
        onWaitlist={() => pickView('waitlisted')}
      />
    );

  const moreActive = (inPills ? 0 : 1) + (sort !== 'newest' && sortable ? 1 : 0);
  const active = [
    ...(inPills
      ? []
      : [{ key: 'view', label: VIEW_LABELS[view], onRemove: () => pickView('all') }]),
    ...(sort !== 'newest' && sortable
      ? [{ key: 'sort', label: SORTS[sort], onRemove: () => setSort('newest') }]
      : []),
  ];

  const filterPanel = (
    <Popover open={filtersOpen} onOpenChange={setFiltersOpen}>
      <PopoverTrigger render={<FilterButton count={moreActive} size="sm" />} />
      <PopoverContent
        stagger
        align="start"
        aria-label="Süzgeç"
        className="flex w-80 max-w-[calc(100vw-2rem)] flex-col gap-4 p-4"
      >
        {sortable ? (
          <ChoiceGroup
            label="Sıralama"
            value={sort}
            options={Object.entries(SORTS).map(([value, label]) => ({ value, label }))}
            onChange={(next) => {
              setSort(next as Sort);
              setPage(1);
            }}
          />
        ) : null}
        <ChoiceGroup
          label="Göster"
          value={view}
          options={[
            ...PILL_VIEWS.map((option) => ({ ...option, count: counts[option.value] })),
            ...moreViews.map((option) => ({ ...option, count: moreCounts[option.value] })),
          ]}
          onChange={(next) => pickView(next as ListView)}
        />
      </PopoverContent>
    </Popover>
  );

  const pageIds = slice.map((ticket) => ticket.id);
  const columns: DataListColumn<Ticket>[] = [
    // The boxes choose whom to mail: none for who may not
    ...(apartView || !onMail
      ? []
      : [
          {
            ...selectionColumn<Ticket>({
              selection,
              pageIds,
              idOf: (ticket) => ticket.id,
              nameOf: (ticket) => ticketRosterRow(ticket, people, event).name,
            }),
            // A phone mails from Diğer; the boxes would leave the name no room
            from: 'sm' as const,
          },
        ]),
    {
      id: 'person',
      width: 'minmax(0,1fr)',
      header: 'Kişi',
      cell: (ticket) => <PersonCell ticket={ticket} people={people} event={event} />,
    },
    ...(columnChoice.isShown('type')
      ? [
          {
            id: 'type',
            width: '7rem',
            from: 'md' as const,
            header: 'Tür',
            cell: (ticket: Ticket) => <StatusChip kind={ticketTypeStatus(ticket.ticketType)} />,
          },
        ]
      : []),
    {
      id: 'state',
      width: { base: '6.75rem', sm: '10.5rem' },
      header: 'Durum',
      cell: (ticket) => <StateCell ticket={ticket} place={places.get(ticket.id)} />,
    },
    ...(columnChoice.isShown('code')
      ? [
          {
            id: 'code',
            width: '7.5rem',
            from: 'lg' as const,
            header: 'Bilet kodu',
            cell: (ticket: Ticket) => (
              <span className="text-secondary-foreground font-mono text-xs tabular-nums">
                {ticket.code || '—'}
              </span>
            ),
          },
        ]
      : []),
    ...(columnChoice.isShown('source')
      ? [
          {
            id: 'source',
            width: '9rem',
            from: 'lg' as const,
            header: 'Kaynak',
            cell: (ticket: Ticket) => (
              <span className={cn('text-secondary-foreground block truncate', TEXT_SECONDARY)}>
                {ticketRosterRow(ticket, people, event).sourceFormLabel}
              </span>
            ),
          },
        ]
      : []),
    ...(columnChoice.isShown('created')
      ? [
          {
            id: 'created',
            width: '6.5rem',
            from: 'lg' as const,
            header: 'Kayıt',
            cell: (ticket: Ticket) => (
              <span className={cn('text-secondary-foreground', TEXT_SECONDARY)}>
                {ticketRosterRow(ticket, people, event).createdAtLabel}
              </span>
            ),
          },
        ]
      : []),
    {
      id: 'menu',
      width: '2.5rem',
      label: 'Eylemler',
      interactive: true,
      cell: (ticket) => (
        <RowActions
          ticket={ticket}
          name={ticketRosterRow(ticket, people, event).name}
          canAttend={Boolean(onMarkAttended) && sessions.length > 0}
          entered={enteredEverySession(ticket, sessions)}
          eventEnded={eventEnded}
          onAttend={() => askEntry(ticket)}
          onResend={onResend}
          onRenew={onRenew}
          onCancel={onCancel}
          onRestore={onRestore}
          onPromote={onPromote}
        />
      ),
    },
  ];

  return (
    <div className={cn('flex flex-col gap-3', fits && 'md:min-h-0 md:flex-1')}>
      {/* The capacity sits at the end of the command bar where there is room, under it on a phone */}
      <div className="relative flex flex-col gap-2">
        {commands}
        {capacityLine}
      </div>
      <ListToolbar
        query={query}
        onQuery={(value) => {
          setQuery(value);
          setPage(1);
        }}
        placeholder="Ad, e-posta, bilet kodu"
        searchLabel="Katılımcı ara"
        views={pillViews}
        view={inPills ? view : ('' as ListView)}
        onView={pickView}
        columns={
          <ColumnPicker
            columns={COLUMNS}
            isShown={columnChoice.isShown}
            onToggle={columnChoice.toggle}
          />
        }
      >
        {filterPanel}
      </ListToolbar>
      <ActiveFilters filters={active} onClear={clearFilters} />
      {respondentView && renderRespondents ? (
        renderRespondents(view as RespondentView, query)
      ) : failed ? (
        <LoadError title="Kayıtlar yüklenemedi" onRetry={onRetry} />
      ) : (
        <>
          {/* As SkyForms' answers: the rows scroll inside, the count and the pages stay under them */}
          <ListBody label="Katılımcılar">
            <DataList
              aria-label="Katılımcılar"
              columns={columns}
              rows={slice}
              getRowId={(ticket) => ticket.id}
              rowLabel={(ticket) => ticketRosterRow(ticket, people, event).name}
              onRowSelect={(ticket) => onOpenTicket(ticket)}
              rowClassName={(ticket) => (openTicket?.id === ticket.id ? 'bg-card' : undefined)}
              empty={{
                title: emptyMessage,
                children: filtered ? <ClearFiltersButton onClear={clearFilters} /> : undefined,
              }}
            />
          </ListBody>
          <ListFooter
            total={rows.length}
            page={safePage}
            totalPages={totalPages}
            pageSize={PAGE_SIZE}
            onPage={setPage}
          />
        </>
      )}
      <Drawer
        open={openTicket !== null}
        onClose={() => onOpenTicket(null)}
        title={openTicket ? ticketRosterRow(openTicket, people, event).name : 'Kayıt'}
      >
        {openTicket ? (
          <TicketPanel
            ticket={openTicket}
            people={people}
            event={event}
            sessions={sessions}
            onMarkAttended={onMarkAttended ? askEntry : undefined}
            onResend={onResend}
            onRenew={onRenew}
            onCancel={onCancel}
            onRestore={onRestore}
            onPromote={onPromote}
            eventEnded={eventEnded}
          />
        ) : null}
        {openTicket ? (
          <>
            {dialogs}
            {entryDialog}
          </>
        ) : null}
      </Drawer>
      {openTicket ? null : (
        <>
          {dialogs}
          {entryDialog}
        </>
      )}
    </div>
  );
}

/** "Oturum": which session the entry is for; an entered or cancelled one cannot be chosen. */
function EntrySessionField({
  sessions,
  entered,
  initial,
  onChange,
}: {
  sessions: readonly DoorSession[];
  entered: ReadonlySet<string>;
  initial: string;
  onChange: (id: string) => void;
}) {
  const [value, setValue] = useState(initial);
  // Not running now (another day, later today, over): said under the choice, not blocking
  const note = doorSessionTiming(sessions.find((session) => session.id === value));
  return (
    <label className="flex flex-col gap-1.5">
      <span className={cn('text-secondary-foreground font-medium', TEXT_SECONDARY)}>Oturum</span>
      <Select
        aria-label="Oturum"
        value={value}
        onChange={(change) => {
          setValue(change.target.value);
          onChange(change.target.value);
        }}
      >
        <option value="">Oturum seç</option>
        {sessions.map((session) => (
          <option
            key={session.id}
            value={session.id}
            disabled={entered.has(session.id) || Boolean(session.cancelled)}
          >
            {doorSessionLabel(session)}
            {entered.has(session.id) ? ' · girişi var' : ''}
          </option>
        ))}
      </Select>
      {note ? <span className={cn('text-muted-foreground', TEXT_SECONDARY)}>{note}</span> : null}
    </label>
  );
}

/** The open view in the address, so a reload or a shared link keeps it; Tümü leaves it out. */
function setViewParam(view: ListView) {
  const url = new URL(window.location.href);
  if (view === 'all') url.searchParams.delete(PARTICIPANT_VIEW_PARAM);
  else url.searchParams.set(PARTICIPANT_VIEW_PARAM, PARTICIPANT_VIEW_SLUGS[view]);
  window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
}

/** A group of choices in the filter panel, laid out as Forms' answer filters. */
function ChoiceGroup({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: readonly {
    value: string;
    label: string;
    count?: number;
    dot?: string;
    wide?: boolean;
  }[];
  onChange: (value: string) => void;
}) {
  return (
    <div role="group" aria-label={label} className="space-y-2">
      <p className="text-subtle-foreground text-xs font-medium">{label}</p>
      <div className="grid grid-cols-2 gap-1.5">
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            aria-pressed={value === option.value}
            onClick={() => onChange(option.value)}
            className={cn(
              'flex h-8 items-center gap-1.5 rounded-md border px-2 text-xs transition-colors',
              option.wide && 'col-span-2',
              value === option.value
                ? 'border-border-strong bg-accent-strong text-foreground'
                : 'border-border bg-muted text-secondary-foreground hover:text-foreground',
            )}
          >
            {option.dot ? (
              <span className={cn('size-1.5 shrink-0 rounded-full', option.dot)} />
            ) : null}
            <span className="min-w-0 flex-1 truncate text-left">{option.label}</span>
            {option.count !== undefined ? (
              <span className="text-subtle-foreground tabular-nums">{option.count}</span>
            ) : null}
          </button>
        ))}
      </div>
    </div>
  );
}

/**
 * The capacity in one line (core docs/event-capacity.md): "78 yer kaldı · Bekleme listesi 0",
 * the waiting list opening its view. Nothing while there is neither a bound nor a list.
 */
function CapacityLine({
  active,
  capacity,
  waitlisted,
  onWaitlist,
}: {
  active: number;
  capacity: number;
  waitlisted: number;
  onWaitlist: () => void;
}) {
  if (!(capacity > 0) && waitlisted === 0) return null;
  const room =
    capacity > 0
      ? active > capacity
        ? `${active - capacity} kişi fazla`
        : active >= capacity
          ? 'Kontenjan doldu'
          : `${capacity - active} yer kaldı`
      : null;
  return (
    <span
      className={cn(
        'text-muted-foreground flex flex-wrap items-center gap-x-1.5 xl:absolute xl:top-1 xl:right-0 xl:whitespace-nowrap',
        TEXT_SECONDARY,
      )}
    >
      {room ? (
        <span className={capacity > 0 && active >= capacity ? 'text-warning' : undefined}>
          {room}
        </span>
      ) : null}
      {room ? <span aria-hidden>·</span> : null}
      <button
        type="button"
        onClick={onWaitlist}
        aria-label={`Bekleme listesi, ${waitlisted} kişi`}
        className="hover:text-foreground underline-offset-2 hover:underline"
      >
        Bekleme listesi{' '}
        <span className={cn('tabular-nums', waitlisted ? 'text-warning' : undefined)}>
          {waitlisted}
        </span>
      </button>
    </span>
  );
}

/** Who: the name, the e-mail, and what needs a look (Forms' decision, the cancel reason). */
function PersonCell({
  ticket,
  people,
  event,
}: {
  ticket: Ticket;
  people: Map<string, Person>;
  event?: TicketSourceEvent | null;
}) {
  const row = ticketRosterRow(ticket, people, event);
  const cancelled = isTicketCancelled(ticket);
  // Forms declined the answer after the Ticket: kept until the organizer cancels it (K6)
  const rejected =
    !cancelled && Boolean(ticket.formsRejectedAt || ticket.formsStatus === 'declined');
  const formsPending = !cancelled && !rejected && ticket.formsStatus === 'pending';
  return (
    <DataListTitle
      // On a phone the name takes the avatar's room
      leading={
        <span className="hidden sm:block">
          <Avatar name={row.name} email={row.email} size="sm" />
        </span>
      }
      title={row.name}
      subtitle={
        <span className="flex min-w-0 flex-col">
          <span className="block truncate">{row.email || '—'}</span>
          {cancelled && ticket.cancelReason ? (
            <span className="block truncate">Gerekçe: {ticket.cancelReason}</span>
          ) : null}
          {rejected ? (
            <span className="text-destructive block truncate">Forms’ta reddedildi</span>
          ) : formsPending ? (
            <span className="text-warning block truncate">Forms’ta yeniden onay bekliyor</span>
          ) : null}
        </span>
      }
    />
  );
}

/** Where the registration stands: cancelled, waiting, in, ticket not sent, or not come yet. */
function StateCell({ ticket, place }: { ticket: Ticket; place?: number }) {
  if (isTicketCancelled(ticket)) {
    return <StatusChip kind="cancelled" label={cancelledLabel(ticket)} />;
  }
  if (ticket.status === 'waitlisted') {
    const waited = waitedFor(ticket.waitlistedAt ?? ticket.createdAt);
    return <StatusChip kind="pending" label={waitlistLabel(place, waited)} />;
  }
  const entry = lastCheckInAt(ticket);
  if (entry) return <StatusChip kind="checked-in" label={`Girdi ${formatEntry(entry)}`} />;
  if (ticket.sent === false) return <StatusChip kind="pending" label="Bilet gitmedi" />;
  return <span className={cn('text-muted-foreground', TEXT_SECONDARY)}>Gelmedi</span>;
}

/** A row's actions, all in its one menu; none drawn when the reader may do none. */
function RowActions({
  ticket,
  name,
  canAttend,
  entered,
  eventEnded,
  onAttend,
  onResend,
  onRenew,
  onCancel,
  onRestore,
  onPromote,
}: {
  ticket: Ticket;
  name: string;
  canAttend: boolean;
  /** Every session already has the person's entry. */
  entered: boolean;
  eventEnded: boolean;
  onAttend: () => void;
  onResend?: (ticket: Ticket) => void;
  onRenew?: (ticket: Ticket) => void;
  onCancel?: (ticket: Ticket) => void;
  onRestore?: (ticket: Ticket) => void;
  onPromote?: (ticket: Ticket) => void;
}) {
  const cancelled = isTicketCancelled(ticket);
  const waiting = ticket.status === 'waitlisted';
  const shut = cancelShut(ticket, eventEnded);
  const items: ReactNode[] = [];
  if (waiting) {
    if (onPromote) {
      items.push(
        <MenuItem
          key="promote"
          icon={ChevronsUp}
          disabled={eventEnded}
          onClick={() => onPromote(ticket)}
        >
          {eventEnded ? withReason('Öne al', EVENT_OVER) : 'Öne al'}
        </MenuItem>,
      );
    }
    if (onCancel) {
      items.push(
        <MenuItem
          key="leave"
          icon={Ban}
          destructive
          disabled={eventEnded}
          onClick={() => onCancel(ticket)}
        >
          Listeden çıkar
        </MenuItem>,
      );
    }
  } else if (cancelled) {
    if (onRestore) {
      items.push(
        <MenuItem
          key="restore"
          icon={RotateCcw}
          disabled={eventEnded}
          onClick={() => onRestore(ticket)}
        >
          {eventEnded ? withReason('Geri al', EVENT_OVER) : 'Geri al'}
        </MenuItem>,
      );
    }
  } else {
    if (canAttend) {
      items.push(
        <MenuItem key="attend" icon={CheckCircle2} disabled={entered} onClick={onAttend}>
          {entered ? 'Girişi var' : 'Girdi işaretle'}
        </MenuItem>,
      );
    }
    if (onResend) {
      items.push(
        <MenuItem key="resend" icon={Send} onClick={() => onResend(ticket)}>
          Bileti yeniden gönder
        </MenuItem>,
      );
    }
    if (onRenew) {
      items.push(
        <MenuItem key="renew" icon={RefreshCw} onClick={() => onRenew(ticket)}>
          Bağlantıyı yenile
        </MenuItem>,
      );
    }
    if (onCancel) {
      if (items.length) items.push(<MenuSeparator key="sep" />);
      items.push(
        <MenuItem
          key="cancel"
          icon={Ban}
          destructive
          disabled={shut !== null}
          onClick={() => onCancel(ticket)}
        >
          {shut ? withReason('Bileti iptal et', shut) : 'Bileti iptal et'}
        </MenuItem>,
      );
    }
  }
  if (!items.length) return null;
  return <RowMenu rowName={name}>{items}</RowMenu>;
}

function withReason(label: string, reason: string) {
  return (
    <span>
      {label}
      <span className="text-muted-foreground block text-xs">{reason}</span>
    </span>
  );
}

/** "Sırada 2 · 3 gün": the place in the waiting list and how long it has waited. */
function waitlistLabel(place: number | undefined, waited: string | null): string {
  const head = place ? `Sırada ${place}` : 'Sırada';
  return waited ? `${head} · ${waited}` : head;
}

/** "İptal · 24 Kas 13:05": when the ticket was cancelled, if core says so. */
function cancelledLabel(ticket: Ticket): string {
  return ticket.cancelledAt ? `İptal · ${formatEntry(ticket.cancelledAt)}` : 'İptal';
}
