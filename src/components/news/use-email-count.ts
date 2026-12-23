'use client';

import { useCallback, useEffect, useState } from 'react';
import { newsApi, type NewsEmailAudience, type NewsEmailCount } from '@/lib/api/news';
import { audienceKey, noAudience } from '@/lib/news-email';
import { newsProblemMessage } from '@/lib/news-ui';

export type EmailCountState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; count: NewsEmailCount };

/**
 * Who the e-mail would reach now (core counts them): the version's own audience, or `audience`
 * (null while none is chosen). An answer for an audience no longer chosen is never shown.
 */
export function useEmailCount(
  newsId: string | null | undefined,
  version: 'latest' | 'pending',
  audience?: NewsEmailAudience | null,
  wait = 0,
): { state: EmailCountState; retry: () => void } {
  const [attempt, setAttempt] = useState(0);
  const [held, setHeld] = useState<{ key: string; state: EmailCountState } | null>(null);
  const own = audience === undefined;
  const chosen = own ? 'own' : noAudience(audience) ? '' : audienceKey(audience);
  const key = newsId && chosen ? `${newsId} ${version} ${chosen} ${attempt}` : '';

  useEffect(() => {
    if (!key || !newsId) return undefined;
    let cancelled = false;
    const asked =
      chosen === 'own'
        ? undefined
        : chosen === 'all'
          ? { all: true }
          : { teamIds: chosen.split(',') };
    const timer = window.setTimeout(() => {
      void Promise.resolve()
        .then(() => newsApi.emailCount(newsId, version, asked))
        .then(
          (count) => {
            if (!cancelled) setHeld({ key, state: { status: 'ready', count } });
          },
          (cause) => {
            if (cancelled) return;
            const message = newsProblemMessage(cause, 'Kişi sayısı okunamadı.');
            setHeld({ key, state: { status: 'error', message } });
          },
        );
    }, wait);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [key, newsId, version, chosen, wait]);

  const retry = useCallback(() => setAttempt((value) => value + 1), []);
  if (!key) return { state: { status: 'idle' }, retry };
  return { state: held?.key === key ? held.state : { status: 'loading' }, retry };
}
