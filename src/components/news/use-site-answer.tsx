'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { NoteField } from '@/components/news/NewsNoteField';
import { ProblemError } from '@/lib/api/core';
import { newsApi, type NewsSiteRequest } from '@/lib/api/news';
import { isStaleNews, newsProblemMessage } from '@/lib/news-ui';
import { useConfirm } from '@/lib/ui/use-confirm';
import { useNotify } from '@/lib/ui/use-notify';

/** The version a site is asked to show. */
export type SiteAsk = {
  newsId: string;
  versionId: string;
  title: string;
  surface: string;
  siteName: string;
  /** An earlier version is on the site now. */
  onSite: boolean;
  /** What says the site's answer: the pressed button goes with it, so the keyboard goes there. */
  focus: () => HTMLElement | null;
};

const NOTE_MISSING = new Error('note');
const FAILED = 'Yanıt kaydedilemedi';

const askKey = (ask: SiteAsk) => `${ask.newsId}:${ask.surface}:${ask.versionId}`;

/** Another answer, a newer version or YK's decision came first: what the page shows is old. */
function staleText(err: unknown): string | null {
  if (isStaleNews(err)) return newsProblemMessage(err, FAILED);
  if (!(err instanceof ProblemError)) return null;
  if (err.code === 'news_site_not_allowed') return newsProblemMessage(err, FAILED);
  return err.status === 404 ? 'Bu istek artık yok. Güncel hâli yüklendi.' : null;
}

/** Puts the keyboard back when the pressed button took it along; never takes it from a field. */
function keepFocus(pressed: Element | null, ask: SiteAsk) {
  const to =
    pressed instanceof HTMLElement && pressed.isConnected && !pressed.matches(':disabled')
      ? pressed
      : ask.focus();
  const at = document.activeElement;
  if (to && at !== to && (!at || at.contains(to))) to.focus();
}

/**
 * A site's answer to a version that asks for it: accepting is one press, as the answer may change
 * until YK decides; declining asks why. `onAnswered` and `onStale` read the page's data again;
 * the buttons wait for them.
 */
export function useSiteAnswer({
  onAnswered,
  onStale,
}: {
  onAnswered: (answer: NewsSiteRequest) => Promise<void>;
  onStale: (message: string, ask: SiteAsk) => Promise<void>;
}): {
  accept: (ask: SiteAsk) => void;
  decline: (ask: SiteAsk) => void;
  busy: boolean;
  /** Why the last acceptance did not go through, for that request; a refusal's is in its question. */
  errorOf: (ask: SiteAsk) => string | null;
  dialog: ReactNode;
} {
  const notify = useNotify();
  const [confirm, dialog] = useConfirm();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ key: string; text: string } | null>(null);
  const answered = useRef<{ pressed: Element | null; ask: SiteAsk } | null>(null);

  // Once the answer is drawn and the buttons work again
  useEffect(() => {
    if (busy || !answered.current) return undefined;
    const { pressed, ask } = answered.current;
    answered.current = null;
    keepFocus(pressed, ask);
    // A side panel takes the keyboard to itself a frame after the button under it went away
    const frame = requestAnimationFrame(() => keepFocus(pressed, ask));
    return () => cancelAnimationFrame(frame);
  }, [busy]);

  async function accept(ask: SiteAsk) {
    if (busy) return;
    const pressed = document.activeElement;
    setBusy(true);
    setError(null);
    try {
      const answer = await newsApi.acceptForSite(ask.newsId, ask.surface, ask.versionId);
      notify.success(`${ask.siteName} için kabul edildi`);
      await onAnswered(answer);
    } catch (err) {
      const stale = staleText(err);
      if (stale) await onStale(stale, ask);
      else setError({ key: askKey(ask), text: newsProblemMessage(err, FAILED) });
    } finally {
      answered.current = { pressed, ask };
      setBusy(false);
    }
  }

  function decline(ask: SiteAsk) {
    const note = { value: '' };
    setError(null);
    confirm({
      title: `"${ask.title}" ${ask.siteName} için geri çevrilsin mi?`,
      description: `Gönderen gerekçeyi görür. YK karar verene kadar yanıtını değiştirebilirsin.${
        ask.onSite
          ? ' YK haberi öteki yayın yerleri için onaylarsa sitendeki önceki sürüm de kalkar.'
          : ''
      }`,
      content: <NoteField label="Gerekçe" required onChange={(value) => (note.value = value)} />,
      actionLabel: 'Geri çevir',
      onConfirm: async () => {
        const text = note.value.trim();
        if (!text) throw NOTE_MISSING;
        let answer: NewsSiteRequest;
        try {
          answer = await newsApi.declineForSite(ask.newsId, ask.surface, ask.versionId, text);
        } catch (err) {
          const stale = staleText(err);
          if (!stale) throw err;
          await onStale(stale, ask);
          return;
        }
        notify.success(`${ask.siteName} için geri çevrildi`);
        await onAnswered(answer);
      },
      focusAfter: ask.focus,
      failure: (err) => (err === NOTE_MISSING ? 'Gerekçe yaz.' : newsProblemMessage(err, FAILED)),
    });
  }

  return {
    accept: (ask) => void accept(ask),
    decline,
    busy,
    errorOf: (ask) => (error?.key === askKey(ask) ? error.text : null),
    dialog,
  };
}
