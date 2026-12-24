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
import {
  findLost,
  isMessageLog,
  LOST_FOR_MS,
  messageMoves,
  messageProblem,
  sameMessage,
  sendLeftOpen,
  type LostMessage,
} from '@/lib/event-messages';
import { useConfirm } from '@/lib/ui/use-confirm';
import { useNotify } from '@/lib/ui/use-notify';

/** How often the list is read again while a message is on its way, or its answer was lost. */
const FOLLOW_MS = 15_000;

const EMPTY: EventMessageDraft = {
  title: '',
  body: '',
  audience: ['active'],
  aboutThisEvent: false,
};

const written = (draft: EventMessageDraft) => draft.title.trim() !== '' || draft.body.trim() !== '';

/** What to do after an answer was lost. */
function lostNotice(absent: boolean, held: boolean): string {
  if (absent) return 'Mesaj gönderilmedi. Yeniden gönderebilirsin.';
  return held
    ? 'Önceki mesaj gönderilmiş olabilir, aşağıya bak. Belli olana kadar (en çok 2 dakika) başka mesaj gönderilemez.'
    : 'Gönderilmiş olabilir, aşağıya bak. Listede yoksa aynı metni yeniden gönder; iki kez gitmez.';
}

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
  // A second click before the button is drawn as busy sends, or takes back, nothing more
  const sendingNow = useRef(false);
  const undoingNow = useRef(new Set<string>());
  const [problem, setProblem] = useState<string | null>(null);
  const [logProblem, setLogProblem] = useState<string | null>(null);
  const [messages, setMessages] = useState<EventMessage[] | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [justSent, setJustSent] = useState<string | null>(null);
  // How many already have the failed message being written again
  const [again, setAgain] = useState<number | null>(null);
  // The one read by the callbacks as it is now, the other drawn
  const lostNow = useRef<LostMessage | null>(null);
  const [lost, setLost] = useState<LostMessage | null>(null);
  const title = useRef<HTMLInputElement>(null);

  const mark = useCallback((next: LostMessage | null) => {
    lostNow.current = next;
    setLost(next);
  }, []);

  const read = useCallback(async () => {
    const startedAt = Date.now();
    try {
      const answer = await eventMessagesApi.list(eventId);
      const rows = isMessageLog(answer) ? answer : [];
      setMessages(rows);
      setFailed(null);
      const missing = lostNow.current;
      if (!missing) return;
      if (findLost(rows, missing)) {
        mark(null);
        setProblem(null);
        setAgain(null);
        setDraft((typed) => (sameMessage(typed, missing.draft) ? EMPTY : typed));
        notify.success('Mesaj gönderime alınmış', 'Aşağıdaki listede.');
      } else if (!missing.absent && startedAt - missing.lastAt >= LOST_FOR_MS) {
        mark({ ...missing, absent: true });
      }
    } catch (err) {
      setFailed(messageProblem(err, 'Mesajlar yüklenemedi.'));
    }
  }, [eventId, mark, notify]);
  useEffect(() => {
    if (open) void read();
  }, [open, read]);

  const unsure = lost !== null && !lost.absent;
  const following = open && (unsure || Boolean(messages?.some(messageMoves)));
  useEffect(() => {
    if (!following) return;
    const timer = setInterval(() => void read(), FOLLOW_MS);
    return () => clearInterval(timer);
  }, [following, read]);

  function write(next: EventMessageDraft) {
    setDraft(next);
    if (!written(next)) setAgain(null);
  }

  function close() {
    // Until its fate is known the text stays: only it may be sent again
    if (!unsure) {
      setDraft(EMPTY);
      setAgain(null);
      mark(null);
    }
    setProblem(null);
    setLogProblem(null);
    setJustSent(null);
    onClose();
  }

  async function send() {
    if (sendingNow.current) return;
    const body = { ...draft, title: draft.title.trim(), body: draft.body.trim() };
    const earlier = lostNow.current;
    const repeat = earlier !== null && sameMessage(earlier.draft, body);
    if (earlier && !earlier.absent && !repeat) return;
    const at = Date.now();
    const attempt: LostMessage = repeat
      ? { ...earlier, lastAt: at, absent: false }
      : {
          key: crypto.randomUUID(),
          draft: body,
          known: new Set(messages?.map((message) => message.id)),
          firstAt: at,
          lastAt: at,
          absent: false,
        };
    sendingNow.current = true;
    setSending(true);
    setProblem(null);
    try {
      const created = await eventMessagesApi.send(eventId, body, attempt.key);
      mark(null);
      setAgain(null);
      setMessages((rows) => [created, ...(rows ?? []).filter((row) => row.id !== created.id)]);
      setJustSent(created.id);
      setDraft(EMPTY);
      notify.success('Mesaj sıraya alındı', 'Bir dakika içinde geri alabilirsin.');
      await read();
    } catch (err) {
      if (sendLeftOpen(err, repeat)) {
        mark(attempt);
        await read();
      } else {
        mark(null);
        setProblem(messageProblem(err, 'Mesaj gönderilemedi. Tekrar dene.'));
      }
    } finally {
      sendingNow.current = false;
      setSending(false);
    }
  }

  function askSend() {
    if (!again) {
      void send();
      return;
    }
    // The button stays clickable while the question closes, also after a quick answer
    let agreed = false;
    confirm({
      title: `${again} kişi bu mesajı ikinci kez alsın mı?`,
      description: 'Mesaj yalnız ulaşmayanlara gönderilemez, seçtiğin herkese gider.',
      actionLabel: 'Yine de gönder',
      destructive: false,
      onConfirm: () => {
        if (agreed) return;
        agreed = true;
        void send();
      },
    });
  }

  async function undo(message: EventMessage) {
    if (undoingNow.current.has(message.id)) return;
    undoingNow.current.add(message.id);
    setLogProblem(null);
    try {
      await eventMessagesApi.cancel(eventId, message.id);
      notify.success('Mesaj geri alındı');
    } catch (err) {
      setLogProblem(messageProblem(err, 'Mesaj geri alınamadı. Tekrar dene.'));
    }
    await read();
    undoingNow.current.delete(message.id);
  }

  function rewrite(message: EventMessage) {
    const take = () => {
      setDraft({ ...EMPTY, title: message.title, body: message.body, audience: message.audience });
      setAgain((message.status === 'failed' && message.counts?.people) || null);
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
  const held = lost !== null && unsure && written(draft) && !sameMessage(lost.draft, draft);
  return (
    <Drawer
      open={open}
      onClose={close}
      title={writes ? 'Katılımcılara mesaj' : 'Mesajlar'}
      dirty={writes && written(draft) && !unsure}
    >
      {writes ? (
        <MessageForm
          draft={draft}
          onDraft={write}
          counts={counts}
          sending={sending}
          problem={problem}
          again={again}
          held={held}
          notice={lost ? lostNotice(lost.absent, held) : null}
          titleRef={title}
          onSend={askSend}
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
