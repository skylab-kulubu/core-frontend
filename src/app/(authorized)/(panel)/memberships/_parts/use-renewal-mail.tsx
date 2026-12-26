'use client';

import { Notice, useToast } from '@skylab-kulubu/skylcn-ui';
import { Mail } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { FieldLabel } from '@/components/chrome/FieldLabel';
import { SummaryStrip } from '@/components/chrome/ListPage';
import { Command } from '@/components/chrome/object-page/CommandBar';
import { membershipsApi, type MembershipYear, type RenewalMail } from '@/lib/api/memberships';
import { ANSWER_WAIT_MS } from '@/lib/club-membership';
import {
  lastSentLine,
  renewalClosed,
  renewalMail,
  renewalMoved,
  renewalProblem,
  renewalQuestion,
  sentOn,
  skippedFigures,
} from '@/lib/membership-renewal';
import type { ConfirmRequest } from '@/lib/ui/use-confirm';
import { useNotify } from '@/lib/ui/use-notify';

const NAME = 'Yenileme postası';

/** Whom it does not go to, the last sending and the mail itself, under the question. */
function Preview({ mail }: { mail: RenewalMail }) {
  const skipped = skippedFigures(mail);
  const text = renewalMail(mail);
  return (
    <div className="space-y-3 pt-3">
      {mail.lastSent ? (
        <Notice tone="warning" title={lastSentLine(mail.lastSent)}>
          {mail.recipients ? 'O günden beri yenilemeyen yeniden alır.' : null}
        </Notice>
      ) : null}
      {skipped.length ? (
        <div className="space-y-1">
          <FieldLabel>Gitmeyecekler</FieldLabel>
          <SummaryStrip label="Gitmeyecekler" items={skipped} />
        </div>
      ) : null}
      {mail.recipients ? (
        <div className="space-y-1">
          <FieldLabel>Posta</FieldLabel>
          <div
            role="group"
            aria-label="Posta metni"
            // On a short screen the question scrolls, and nothing else in it takes the keyboard
            tabIndex={0}
            className="border-border-subtle text-secondary-foreground focus-visible:ring-ring space-y-2 rounded-md border px-3 py-2.5 text-[13px]/5 outline-hidden focus-visible:ring-2"
          >
            <p className="text-foreground font-medium">{text.subject}</p>
            <p>{text.opening}</p>
            <p>{text.fee}</p>
            {text.payment ? (
              <div>
                <p className="text-foreground font-medium">Nasıl ödenir</p>
                <p className="wrap-anywhere whitespace-pre-line">{text.payment}</p>
              </div>
            ) : null}
            <p>{text.closing}</p>
            <p className="text-muted-foreground text-xs">
              {text.reason} · {text.unsubscribe}
            </p>
          </div>
        </div>
      ) : null}
    </div>
  );
}

const questionOf = (mail: RenewalMail) => ({
  ...renewalQuestion(mail),
  content: <Preview mail={mail} />,
});

/**
 * "Yenileme postası gönder" (core docs/club-membership.md "The renewal mail"): asks last year's
 * members to renew. It goes only from its preview, which is read afresh each time. Neither the
 * command nor the last sending is there while core has no such mail for the person, this year is
 * not opened or no year came before it.
 */
export function useRenewalMail({
  may,
  years,
  round,
  confirm,
  onSent,
}: {
  may: boolean;
  /** The years that have begun. */
  years: readonly MembershipYear[];
  /** Changes when the page is read again. */
  round: number;
  confirm: (request: ConfirmRequest) => void;
  /** It was sent, or may have been, or cannot be any more: the page is to be read again. */
  onSent: () => void;
}): { command: ReactNode; lastSending: ReactNode } {
  const notify = useNotify();
  const { add, close } = useToast();
  /** The toast of a preview that did not open: it stays until closed, or opened again. */
  const failed = useRef('');
  /** Null until core answers; `unread`: it could not say. */
  const [read, setRead] = useState<RenewalMail | 'closed' | 'unread' | null>(null);
  const [opening, setOpening] = useState(false);
  const asking = useRef(false);
  const offered =
    may &&
    years.some((year) => year.state === 'current') &&
    years.some((year) => year.state === 'past');

  useEffect(() => {
    if (!offered) return;
    let left = false;
    membershipsApi
      .renewal()
      .then((mail) => {
        if (!left) setRead(mail);
      })
      .catch((error: unknown) => {
        if (!left) setRead(renewalClosed(error) ? 'closed' : 'unread');
      });
    return () => {
      left = true;
    };
  }, [offered, round]);

  if (!offered || !read || read === 'closed') return { command: null, lastSending: null };

  const fresh = () =>
    membershipsApi.renewal({ cache: 'no-store', signal: AbortSignal.timeout(ANSWER_WAIT_MS) });

  function ask(first: RenewalMail) {
    /** What is on screen; null once it is known to be old and could not be read again. */
    let seen: RenewalMail | null = first;
    // One decision is one key: a try whose answer was lost is asked again with it
    let key = crypto.randomUUID();
    confirm({
      ...questionOf(first),
      actionLabel: 'Gönder',
      destructive: false,
      onConfirm: async (answered) => {
        try {
          const sent = await membershipsApi.sendRenewal(
            seen?.lastSent?.sentAt,
            key,
            AbortSignal.timeout(ANSWER_WAIT_MS),
          );
          notify.success(`${sent.people} kişiye gönderiliyor`);
        } catch (error) {
          if (renewalMoved(error) || renewalClosed(error)) {
            answered();
            key = crypto.randomUUID();
            seen = await fresh().catch(() => null);
          }
          throw error;
        } finally {
          onSent();
        }
      },
      failure: (error) =>
        renewalMoved(error) && !seen
          ? `${renewalProblem(error)} Yeni sayılar okunamadı; pencereyi kapatıp yeniden aç.`
          : renewalProblem(error),
      afterFailure: () => (seen ? questionOf(seen) : { blocked: true }),
    });
  }

  async function open() {
    if (asking.current) return;
    asking.current = true;
    setOpening(true);
    if (failed.current) close(failed.current);
    try {
      ask(await fresh());
    } catch (error) {
      const closed = renewalClosed(error);
      failed.current = add({
        title: closed ? renewalProblem(error) : 'Önizleme açılamadı. Yeniden dene.',
        type: 'error',
        priority: 'high',
      });
      if (closed) onSent();
    } finally {
      asking.current = false;
      setOpening(false);
    }
  }

  return {
    command: (
      <Command icon={Mail} label={`${NAME} gönder`} busy={opening} onClick={() => void open()} />
    ),
    lastSending:
      read === 'unread' ? null : (
        <SummaryStrip
          label={NAME}
          items={[
            read.lastSent
              ? {
                  key: 'last',
                  label: `${NAME}, son gönderim`,
                  value: sentOn(read.lastSent.sentAt),
                  hint: `${read.lastSent.people} kişi`,
                }
              : { key: 'last', label: NAME, value: 'Henüz gönderilmedi' },
          ]}
        />
      ),
  };
}
