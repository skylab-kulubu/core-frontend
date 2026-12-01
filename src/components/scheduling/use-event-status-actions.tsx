'use client';

import { Checkbox, MenuItem } from '@skylab-kulubu/skylcn-ui';
import { Archive, Ban, Copy, Link2, RotateCcw, Send, Trash2 } from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';
import { FieldLabel } from '@/components/chrome/FieldLabel';
import { TextArea } from '@/components/chrome/TextArea';
import { eventsApi, type CoreEvent } from '@/lib/api/events';
import type { Person } from '@/lib/api/identity';
import { ticketsApi, type Ticket } from '@/lib/api/tickets';
import { publicShortUrl } from '@/lib/api/urls';
import { coreProblemMessage } from '@/lib/core-problems';
import { openEventMail } from '@/lib/event-mail';
import { useCapabilities } from '@/lib/capabilities-context';
import { eventDisplayStatus, eventEndsAt, eventStatusOf } from '@/lib/events-view';
import { lookupPeople } from '@/lib/people-lookup';
import { ticketApplicantName } from '@/lib/tickets-ui';
import { UNDO_HINT, useConfirm } from '@/lib/ui/use-confirm';
import { useNotify } from '@/lib/ui/use-notify';
import { useTeamCan, viewerDecision } from '@/lib/use-app-can';

/** The most core takes as a cancellation reason. */
export const CANCEL_REASON_MAX = 500;

/** What the reader may do to the Event's status, from core's capabilities for its Owner team. */
export type EventStatusRights = {
  /** `event.update`: publish, unpublish, cancel, undo it, close applying. */
  canUpdate: boolean;
  /** `event.delete`: delete a draft. */
  canDelete: boolean;
  /** event:manage (YK, ADMIN): archive a published or cancelled Event (ADR 0066, decision 3). */
  canArchive: boolean;
};

/**
 * The status rights core answers for an Event's Owner team
 * (GET /v1/users/me/capabilities): no group or role name is read. Until the
 * answer is in, or when it cannot be read, nothing is offered; core decides
 * every request anyway.
 */
export function useEventStatusRights(): (
  event: Pick<CoreEvent, 'ownerTeam' | 'viewer'>,
) => EventStatusRights {
  const capabilities = useCapabilities();
  const teamCan = useTeamCan();
  return (event) => {
    const ready = capabilities.status === 'ready';
    // core's decision on the Event itself (viewer.can) when it sends one
    return {
      canUpdate:
        viewerDecision(event, 'event.update') ??
        (ready && teamCan(event.ownerTeam, 'event.update')),
      canDelete:
        viewerDecision(event, 'event.delete') ??
        (ready && teamCan(event.ownerTeam, 'event.delete')),
      // core's viewer.can['event.delete'] on an Event that is no draft is event:manage's
      // alone; the team's answer cannot say so, the person's roles can. Nothing when unread.
      canArchive:
        viewerDecision(event, 'event.delete') ??
        (ready && Boolean(capabilities.data.permissions?.includes('event:manage'))),
    };
  };
}

/** Which status actions the Event offers now (SPEC §2.3); the rights decide who sees them. */
export function eventStatusActions(event: CoreEvent, now = new Date()) {
  const status = eventStatusOf(event);
  const display = eventDisplayStatus(event, now);
  return {
    publish: status === 'draft',
    unpublish: status === 'published',
    cancel: status === 'published' && display !== 'ended',
    uncancel: status === 'cancelled',
    delete: status === 'draft',
    // the rest only event:manage archives (ADR 0066 decision 3; else event_not_draft, core #265)
    archive: status !== 'draft',
    registration: status !== 'cancelled',
  };
}

/** A labelled checkbox for a dialog's question (cancel, undo the cancellation, copy). */
export function CheckboxRow({
  label,
  defaultChecked,
  onChange,
  describedBy,
}: {
  label: string;
  defaultChecked: boolean;
  onChange: (checked: boolean) => void;
  /** The id of a line that says more about the box (read with it). */
  describedBy?: string;
}) {
  const [checked, setChecked] = useState(defaultChecked);
  return (
    <label className="text-secondary-foreground flex items-center gap-2 text-sm">
      <Checkbox
        aria-describedby={describedBy}
        checked={checked}
        onCheckedChange={(next) => {
          setChecked(next);
          onChange(next);
        }}
      />
      {label}
    </label>
  );
}

function CancelFields({
  holders,
  onReason,
  onNotify,
}: {
  holders: number | null;
  onReason: (reason: string) => void;
  onNotify: (notify: boolean) => void;
}) {
  const [reason, setReason] = useState('');
  return (
    <>
      <label className="block space-y-1">
        <FieldLabel>İptal açıklaması (herkese görünür)</FieldLabel>
        <TextArea
          rows={3}
          maxLength={CANCEL_REASON_MAX}
          value={reason}
          onChange={(e) => {
            setReason(e.target.value);
            onReason(e.target.value);
          }}
        />
      </label>
      {holders === 0 ? null : (
        <CheckboxRow
          label={
            holders === null
              ? 'Bilet sahiplerine bildir'
              : `Bilet sahiplerine bildir (${holders} kişi)`
          }
          defaultChecked
          onChange={onNotify}
        />
      )}
    </>
  );
}

/** How many holders the publish question names; the rest are counted. */
export const PUBLISH_NAMES_SHOWN = 5;

/**
 * The named holders' people: a member's Ticket may come without its owner, so
 * the members among the first few rows are read by id (a failed read is
 * skipped and the holder counted).
 */
function namedPeople(rows: readonly Ticket[], known: Map<string, Person>) {
  const ids = rows
    .slice(0, PUBLISH_NAMES_SHOWN)
    .filter((row) => row.ticketType !== 'GUEST' && row.ownerId && !row.owner)
    .map((row) => row.ownerId as string);
  return ids.length ? lookupPeople(ids, known).catch(() => known) : Promise.resolve(known);
}

/** The holders' names, as far as they are known: an id is not a name. */
function holderNames(rows: readonly Ticket[], people: Map<string, Person>): string {
  const names = rows
    .map((row) => {
      const name = ticketApplicantName(row, people);
      return name === row.id || name === row.ownerId ? '' : name;
    })
    .filter(Boolean);
  if (names.length === 0) return '';
  const shown = names.slice(0, PUBLISH_NAMES_SHOWN).join(', ');
  const rest = rows.length - Math.min(names.length, PUBLISH_NAMES_SHOWN);
  return rest > 0 ? `${shown} ve ${rest} kişi daha` : shown;
}

function PublishFields({
  holders,
  names,
  onNotify,
}: {
  holders: number | null;
  names: string;
  onNotify: (notify: boolean) => void;
}) {
  const namesId = useId();
  return (
    <>
      <CheckboxRow
        label={
          holders === null
            ? 'Taslakta eklenen kişilere bilet e-postası gönder'
            : `Taslakta eklenen ${holders} kişiye bilet e-postası gönder`
        }
        defaultChecked
        onChange={onNotify}
        describedBy={names ? namesId : undefined}
      />
      {names ? (
        <p id={namesId} className="text-muted-foreground text-[13px]/5">
          {names}
        </p>
      ) : null}
    </>
  );
}

/**
 * The Event's status actions (publish, unpublish, cancel, undo the
 * cancellation, delete a draft, close or open applying) with their questions,
 * for the list's row menu and the Event's header. `onChanged` gets the Event
 * core answered; `onError` a refusal of an action asked without a question.
 * Render `dialog` once.
 */
export function useEventStatusActions({
  onChanged,
  onError,
}: {
  onChanged: (event: CoreEvent) => void;
  onError: (message: string) => void;
}) {
  const [confirm, dialog] = useConfirm();
  const notify = useNotify();

  async function run(
    write: () => Promise<CoreEvent>,
    success: string,
    failure: string,
  ): Promise<void> {
    try {
      const saved = await write();
      onChanged(saved);
      notify.success(success);
    } catch (err) {
      onError(coreProblemMessage(err, failure));
    }
  }

  function mailHolders(event: CoreEvent) {
    void openEventMail(
      event.id,
      (eventId) => eventsApi.syncMailList(eventId),
      (href) => {
        window.open(href, '_blank', 'noopener,noreferrer');
      },
    ).catch((err: unknown) => onError(coreProblemMessage(err, 'E-posta listesi hazırlanamadı')));
  }

  /** `holders`: the Event's Ticket count when the page has it; else it is read here. */
  async function askCancel(event: CoreEvent, holders?: number) {
    const count =
      holders ??
      (await ticketsApi
        .listByEvent(event.id)
        .then((rows) => rows.length)
        .catch(() => null));
    const fields = { reason: '', notify: count !== 0 };
    confirm({
      title: 'Etkinliği iptal et',
      description: count ? `${count} kayıt var.` : undefined,
      content: (
        <CancelFields
          holders={count}
          onReason={(reason) => {
            fields.reason = reason;
          }}
          onNotify={(next) => {
            fields.notify = next;
          }}
        />
      ),
      actionLabel: 'İptal et',
      failure: 'Etkinlik iptal edilemedi',
      onConfirm: async () => {
        const reason = fields.reason.trim();
        const saved = await eventsApi.cancel(event.id, {
          ...(reason ? { reason } : {}),
          notifyTicketHolders: fields.notify,
        });
        onChanged(saved);
        if (!fields.notify && count !== 0) {
          notify.withAction('Etkinlik iptal edildi', 'Katılımcılara haber ver', () =>
            mailHolders(saved),
          );
        } else {
          notify.success('Etkinlik iptal edildi');
        }
      },
    });
  }

  function askUncancel(event: CoreEvent) {
    const mailed = Boolean(event.cancelNotifiedAt);
    const fields = { notify: mailed };
    confirm({
      title: 'İptali geri al',
      actionLabel: 'Geri al',
      destructive: false,
      content: mailed ? (
        <CheckboxRow
          label="Katılımcılara tekrar bildir"
          defaultChecked
          onChange={(next) => {
            fields.notify = next;
          }}
        />
      ) : undefined,
      failure: 'İptal geri alınamadı',
      onConfirm: async () => {
        const saved = await eventsApi.uncancel(event.id, {
          notifyTicketHolders: mailed && fields.notify,
        });
        onChanged(saved);
        notify.success('İptal geri alındı');
      },
    });
  }

  /** `onDeleted` leaves the deleted Event; `onRestored` follows a Geri al. */
  function askDelete(
    event: CoreEvent,
    { onDeleted, onRestored }: { onDeleted: () => void; onRestored: (event: CoreEvent) => void },
  ) {
    confirm({
      title: `"${event.name}" silinsin mi?`,
      description: `Etkinlik listeden kalkar. ${UNDO_HINT}`,
      actionLabel: 'Etkinliği sil',
      failure: 'Etkinlik silinemedi',
      onConfirm: async () => {
        await eventsApi.delete(event.id);
        notify.undoable(
          'Etkinlik silindi',
          async () => onRestored(await eventsApi.restore(event.id)),
          'Etkinlik geri alındı',
        );
        onDeleted();
      },
    });
  }

  /**
   * Archives a published, cancelled or ended Event (event:manage alone): its
   * own question, naming how many Ticket holders lose it. `holders`: the
   * Event's Ticket count when the page has it; else core's count, else read here.
   */
  async function askArchive(
    event: CoreEvent,
    {
      onDeleted,
      onRestored,
      holders,
    }: { onDeleted: () => void; onRestored: (event: CoreEvent) => void; holders?: number },
  ) {
    const count =
      holders ??
      event.ticketCount ??
      (await ticketsApi
        .listByEvent(event.id)
        .then((rows) => rows.length)
        .catch(() => null));
    confirm({
      title: `"${event.name}" arşivlensin mi?`,
      description: `Etkinlik listelerden ve herkese açık sayfasından kalkar. ${UNDO_HINT}`,
      content: count ? (
        <p className="text-secondary-foreground text-sm">
          Biletli {count} kişi etkinliği artık göremez.
        </p>
      ) : undefined,
      actionLabel: 'Arşivle',
      failure: 'Etkinlik arşivlenemedi',
      onConfirm: async () => {
        await eventsApi.delete(event.id);
        notify.undoable(
          'Etkinlik arşivlendi',
          async () => onRestored(await eventsApi.restore(event.id)),
          'Etkinlik geri alındı',
        );
        onDeleted();
      },
    });
  }

  /**
   * Publishes a draft. When it has Tickets (written while it was a draft),
   * asks first whether core mails their holders "biletin hazır" (ticked by
   * default, as on cancel); without any, or once the Event has ended (core
   * mails no past Event), it publishes without asking. `rows`: the Event's
   * Tickets when the page has them, else they are read here; `people` names
   * the members among them.
   */
  async function publish(
    event: CoreEvent,
    rows?: readonly Ticket[],
    people: Map<string, Person> = new Map(),
  ) {
    const end = eventEndsAt(event);
    const ended = end !== null && end <= Date.now();
    const tickets = ended
      ? []
      : (rows ?? (await ticketsApi.listByEvent(event.id).catch(() => null)));
    if (tickets !== null && tickets.length === 0) {
      return run(
        () => eventsApi.publish(event.id),
        'Etkinlik yayınlandı',
        'Etkinlik yayınlanamadı',
      );
    }
    const named = tickets ? await namedPeople(tickets, people) : people;
    const fields = { notify: true };
    confirm({
      title: 'Etkinliği yayınla',
      content: (
        <PublishFields
          holders={tickets?.length ?? null}
          names={tickets ? holderNames(tickets, named) : ''}
          onNotify={(next) => {
            fields.notify = next;
          }}
        />
      ),
      actionLabel: 'Yayınla',
      destructive: false,
      failure: 'Etkinlik yayınlanamadı',
      onConfirm: async () => {
        const saved = await eventsApi.publish(event.id, { notifyTicketHolders: fields.notify });
        onChanged(saved);
        notify.success('Etkinlik yayınlandı');
      },
    });
  }

  const unpublish = (event: CoreEvent) =>
    run(() => eventsApi.unpublish(event.id), 'Etkinlik taslağa alındı', 'Taslağa alınamadı');

  const setRegistrationClosed = (event: CoreEvent, closed: boolean) =>
    run(
      () => eventsApi.patch(event.id, { registrationClosed: closed }),
      closed ? 'Kayıtlar kapatıldı' : 'Kayıtlar açıldı',
      closed ? 'Kayıtlar kapatılamadı' : 'Kayıtlar açılamadı',
    );

  async function copyApplyLink(event: CoreEvent) {
    if (!event.formAlias) return;
    try {
      await navigator.clipboard.writeText(publicShortUrl(event.formAlias));
      notify.success('Kayıt linki kopyalandı');
    } catch {
      onError('Kayıt linki kopyalanamadı');
    }
  }

  return {
    dialog,
    publish,
    unpublish,
    askCancel,
    askUncancel,
    askDelete,
    askArchive,
    setRegistrationClosed,
    copyApplyLink,
  };
}

export type EventStatusActionsApi = ReturnType<typeof useEventStatusActions>;

/**
 * The list row's "⋯" items (SPEC §5.1): reading items for everyone who sees
 * the Event, status actions only with core's rights. Empty when there is
 * nothing to offer.
 */
export function eventRowMenuItems(
  event: CoreEvent,
  rights: EventStatusRights,
  actions: EventStatusActionsApi,
  {
    onDeleted,
    onRestored,
    onCopy,
  }: {
    onDeleted: () => void;
    onRestored: (event: CoreEvent) => void;
    /** Opens the copy dialog; none when core lets the reader copy nothing of this Event. */
    onCopy?: () => void;
  },
  now = new Date(),
): ReactNode[] {
  const offers = eventStatusActions(event, now);
  const items: ReactNode[] = [];
  // "Herkese açık sayfa" comes here once the site reads Events from core (SPEC §5.1).
  if (onCopy) {
    items.push(
      <MenuItem key="copy" icon={Copy} onClick={onCopy}>
        Kopyala…
      </MenuItem>,
    );
  }
  if (event.formAlias) {
    items.push(
      <MenuItem key="link" icon={Link2} onClick={() => void actions.copyApplyLink(event)}>
        Kayıt linkini kopyala
      </MenuItem>,
    );
  }
  if (rights.canUpdate && offers.publish) {
    items.push(
      <MenuItem key="publish" icon={Send} onClick={() => void actions.publish(event)}>
        Yayınla
      </MenuItem>,
    );
  }
  if (rights.canUpdate && offers.cancel) {
    items.push(
      <MenuItem key="cancel" icon={Ban} destructive onClick={() => void actions.askCancel(event)}>
        İptal et…
      </MenuItem>,
    );
  }
  if (rights.canUpdate && offers.uncancel) {
    items.push(
      <MenuItem key="uncancel" icon={RotateCcw} onClick={() => actions.askUncancel(event)}>
        İptali geri al…
      </MenuItem>,
    );
  }
  if (rights.canDelete && offers.delete) {
    items.push(
      <MenuItem
        key="delete"
        icon={Trash2}
        destructive
        onClick={() => actions.askDelete(event, { onDeleted, onRestored })}
      >
        Sil…
      </MenuItem>,
    );
  }
  if (rights.canArchive && offers.archive) {
    items.push(
      <MenuItem
        key="archive"
        icon={Archive}
        destructive
        onClick={() => void actions.askArchive(event, { onDeleted, onRestored })}
      >
        Arşivle…
      </MenuItem>,
    );
  }
  return items;
}
