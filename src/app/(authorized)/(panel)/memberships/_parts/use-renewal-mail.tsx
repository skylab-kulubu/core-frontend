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
  renewalFacts,
  renewalMoved,
  renewalProblem,
  renewalQuestion,
  sentOn,
  skippedFigures,
} from '@/lib/membership-renewal';
import type { ConfirmRequest } from '@/lib/ui/use-confirm';
import { useNotify } from '@/lib/ui/use-notify';

const NAME = 'Yenileme postası';
const FACTS = 'Postada yazacaklar';

/** The last sending, whom it does not go to and the year's values in the mail, under the question. */
function Preview({ mail }: { mail: RenewalMail }) {
  const skipped = skippedFigures(mail);
  return (
    <div className="space-y-3 pt-3">
      {mail.lastSent ? (
        <Notice tone="warning" title={lastSentLine(mail.lastSent)}>
          {mail.recipients ? 'Yenilemeyenlere bir daha gider.' : null}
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
          <FieldLabel>{FACTS}</FieldLabel>
          <div
            role="group"
            aria-label={FACTS}
            // On a short screen the question scrolls, and nothing else in it takes the keyboard
            tabIndex={0}
            className="border-border-subtle focus-visible:ring-ring rounded-md border px-3 py-2.5 outline-hidden focus-visible:ring-2"
          >
            <dl className="grid grid-cols-[minmax(5rem,7rem)_minmax(0,1fr)] gap-x-4 gap-y-2 text-[13px]/5">
              {renewalFacts(mail).map((row) => (
                <div key={row.label} className="contents">
                  <dt className="text-muted-foreground">{row.label}</dt>
                  <dd className="text-foreground wrap-anywhere whitespace-pre-line">{row.value}</dd>
                </div>
              ))}
            </dl>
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
  elsewhere,
  onSent,
}: {
  may: boolean;
  /** The years that have begun. */
  years: readonly MembershipYear[];
  /** Changes when the page is read again. */
  round: number;
  confirm: (request: ConfirmRequest) => void;
  /** Another question or a drawer of the page is open. */
  elsewhere: boolean;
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
  /** The press whose preview is awaited; null: none, or the reader opened something else since. */
  const awaited = useRef<symbol | null>(null);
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

  // The preview would come over what the reader has turned to, or take its place
  useEffect(() => {
    if (!elsewhere) return;
    awaited.current = null;
    setOpening(false);
  }, [elsewhere]);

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
      failure: (error) => renewalProblem(error, { unread: !seen }),
      afterFailure: () => (seen ? questionOf(seen) : { blocked: true }),
    });
  }

  async function open() {
    if (awaited.current) return;
    const press = Symbol();
    awaited.current = press;
    setOpening(true);
    if (failed.current) close(failed.current);
    try {
      const mail = await fresh();
      if (awaited.current === press) ask(mail);
    } catch (error) {
      if (awaited.current !== press) return;
      const closed = renewalClosed(error);
      failed.current = add({
        title: closed ? renewalProblem(error) : 'Önizleme açılamadı. Yeniden dene.',
        type: 'error',
        priority: 'high',
      });
      if (closed) onSent();
    } finally {
      if (awaited.current === press) {
        awaited.current = null;
        setOpening(false);
      }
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
