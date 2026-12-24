'use client';

import { Notice, Skeleton } from '@skylab-kulubu/skylcn-ui';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Drawer } from '@/components/chrome/Drawer';
import { DrawerProblem } from '@/components/chrome/DrawerProblem';
import { LoadError } from '@/components/chrome/LoadError';
import { MessageForm } from '@/components/scheduling/messages/MessageForm';
import { MessageLog } from '@/components/scheduling/messages/MessageLog';
import {
  eventMessagesApi,
  type EventMessage,
  type EventMessageDraft,
  type EventMessageGroup,
} from '@/lib/api/event-messages';
import { isMessageLog, messageMoves, messageProblem } from '@/lib/event-messages';
import { requestKeys } from '@/lib/team-minutes';
import { useConfirm } from '@/lib/ui/use-confirm';
import { useNotify } from '@/lib/ui/use-notify';

/** How often the list is read again while a message is on its way. */
const FOLLOW_MS = 15_000;

const EMPTY: EventMessageDraft = {
  title: '',
  body: '',
  audience: ['active'],
  aboutThisEvent: false,
};

const written = (draft: EventMessageDraft) => draft.title.trim() !== '' || draft.body.trim() !== '';

/** Katılımcılara mesaj: writing one, taking it back in its first minute, and the ones sent. */
export function EventMessagesDrawer({
  open,
  onClose,
  eventId,
  canSend,
  shut,
  counts,
}: {
  open: boolean;
  onClose: () => void;
  eventId: string;
  /** Edits the Event; who only reads (DK) sees the list. */
  canSend: boolean;
  /** Why no message can be written now, said instead of the form. */
  shut: string | null;
  counts: Record<EventMessageGroup, number | undefined>;
}) {
  const notify = useNotify();
  const [confirm, confirmDialog] = useConfirm();
  const [draft, setDraft] = useState(EMPTY);
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [logProblem, setLogProblem] = useState<string | null>(null);
  const [messages, setMessages] = useState<EventMessage[] | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [clockOffset, setClockOffset] = useState(0);
  const [justSent, setJustSent] = useState<string | null>(null);
  const [keys] = useState(() => requestKeys());
  const title = useRef<HTMLInputElement>(null);

  const read = useCallback(async () => {
    try {
      const rows = await eventMessagesApi.list(eventId);
      setMessages(isMessageLog(rows) ? rows : []);
      setFailed(null);
    } catch (err) {
      setFailed(messageProblem(err, 'Mesajlar yüklenemedi.'));
    }
  }, [eventId]);
  useEffect(() => {
    if (open) void read();
  }, [open, read]);

  const following = open && Boolean(messages?.some(messageMoves));
  useEffect(() => {
    if (!following) return;
    const timer = setInterval(() => void read(), FOLLOW_MS);
    return () => clearInterval(timer);
  }, [following, read]);

  function close() {
    setDraft(EMPTY);
    setProblem(null);
    setLogProblem(null);
    setJustSent(null);
    onClose();
  }

  async function send() {
    const body = { ...draft, title: draft.title.trim(), body: draft.body.trim() };
    setSending(true);
    setProblem(null);
    try {
      const created = await eventMessagesApi.send(eventId, body, keys.keyFor(body));
      keys.settle();
      setClockOffset(Date.parse(created.createdAt) - Date.now());
      setMessages((rows) => [created, ...(rows ?? []).filter((row) => row.id !== created.id)]);
      setJustSent(created.id);
      setDraft(EMPTY);
      notify.success('Mesaj sıraya alındı', 'Bir dakika içinde geri alabilirsin.');
      await read();
    } catch (err) {
      keys.settle(err);
      setProblem(messageProblem(err, 'Mesaj gönderilemedi. Tekrar dene.'));
    } finally {
      setSending(false);
    }
  }

  async function undo(message: EventMessage) {
    setLogProblem(null);
    try {
      await eventMessagesApi.cancel(eventId, message.id);
      notify.success('Mesaj geri alındı');
    } catch (err) {
      setLogProblem(messageProblem(err, 'Mesaj geri alınamadı. Tekrar dene.'));
    }
    await read();
  }

  function rewrite(message: EventMessage) {
    const take = () => {
      setDraft({ ...EMPTY, title: message.title, body: message.body, audience: message.audience });
      setProblem(null);
      title.current?.focus();
    };
    if (!written(draft)) {
      take();
      return;
    }
    confirm({
      title: 'Yazdığın mesajın yerine bu mesaj gelsin mi?',
      actionLabel: 'Yerine koy',
      destructive: true,
      onConfirm: take,
    });
  }

  const writes = canSend && !shut;
  return (
    <Drawer
      open={open}
      onClose={close}
      title={writes ? 'Katılımcılara mesaj' : 'Mesajlar'}
      dirty={writes && written(draft)}
    >
      {writes ? (
        <MessageForm
          draft={draft}
          onDraft={setDraft}
          counts={counts}
          sending={sending}
          problem={problem}
          titleRef={title}
          onSend={() => void send()}
        />
      ) : null}
      {canSend && shut ? <Notice tone="info" title={shut} /> : null}
      <section className="space-y-3 pt-2" aria-label="Gönderilenler">
        <h2 className="text-sm font-semibold">Gönderilenler</h2>
        {logProblem ? <DrawerProblem>{logProblem}</DrawerProblem> : null}
        {failed ? <LoadError title={failed} onRetry={read} /> : null}
        {messages === null ? (
          failed ? null : (
            <Skeleton className="h-20 w-full" />
          )
        ) : messages.length ? (
          <MessageLog
            messages={messages}
            clockOffset={clockOffset}
            justSent={justSent}
            onUndo={canSend ? undo : undefined}
            onRewrite={writes ? rewrite : undefined}
          />
        ) : failed ? null : (
          <p className="text-muted-foreground text-sm">Henüz mesaj gönderilmedi.</p>
        )}
      </section>
      {confirmDialog}
    </Drawer>
  );
}
