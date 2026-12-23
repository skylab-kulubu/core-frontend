'use client';

import { useState, type ReactNode } from 'react';
import { NoteField } from '@/components/news/NewsNoteField';
import { ProblemError } from '@/lib/api/core';
import { newsApi } from '@/lib/api/news';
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
};

const NOTE_MISSING = new Error('note');
const FAILED = 'Yanıt kaydedilemedi';

/** Another answer, a newer version or YK's decision came first: what the page shows is old. */
function staleText(err: unknown): string | null {
  if (isStaleNews(err)) return newsProblemMessage(err, FAILED);
  if (!(err instanceof ProblemError)) return null;
  if (err.code === 'news_site_not_allowed') return newsProblemMessage(err, FAILED);
  return err.status === 404 ? 'Bu istek artık yok. Güncel hâli yüklendi.' : null;
}

/**
 * A site's answer to a version that asks for it: accepting is one press, as the answer may change
 * until YK decides; declining asks why. `onAnswered` and `onStale` read the page's data again.
 */
export function useSiteAnswer({
  onAnswered,
  onStale,
}: {
  onAnswered: () => void;
  onStale: (message: string) => void;
}): {
  accept: (ask: SiteAsk) => void;
  decline: (ask: SiteAsk) => void;
  busy: boolean;
  /** Why the last acceptance did not go through; a refusal's is in its own question. */
  error: string | null;
  dialog: ReactNode;
} {
  const notify = useNotify();
  const [confirm, dialog] = useConfirm();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function accept(ask: SiteAsk) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await newsApi.acceptForSite(ask.newsId, ask.surface, ask.versionId);
      notify.success(`${ask.siteName} için kabul edildi`);
      onAnswered();
    } catch (err) {
      const stale = staleText(err);
      if (stale) onStale(stale);
      else setError(newsProblemMessage(err, FAILED));
    } finally {
      setBusy(false);
    }
  }

  function decline(ask: SiteAsk) {
    const note = { value: '' };
    setError(null);
    confirm({
      title: `"${ask.title}" ${ask.siteName} için geri çevrilsin mi?`,
      description: 'Gönderen gerekçeyi görür. YK karar verene kadar yanıtını değiştirebilirsin.',
      content: <NoteField label="Gerekçe" required onChange={(value) => (note.value = value)} />,
      actionLabel: 'Geri çevir',
      onConfirm: async () => {
        const text = note.value.trim();
        if (!text) throw NOTE_MISSING;
        try {
          await newsApi.declineForSite(ask.newsId, ask.surface, ask.versionId, text);
        } catch (err) {
          const stale = staleText(err);
          if (!stale) throw err;
          onStale(stale);
          return;
        }
        notify.success(`${ask.siteName} için geri çevrildi`);
        onAnswered();
      },
      failure: (err) => (err === NOTE_MISSING ? 'Gerekçe yaz.' : newsProblemMessage(err, FAILED)),
    });
  }

  return { accept: (ask) => void accept(ask), decline, busy, error, dialog };
}
