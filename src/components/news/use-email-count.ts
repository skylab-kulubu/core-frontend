'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { newsApi, type NewsEmailAudience, type NewsEmailCount } from '@/lib/api/news';
import { audienceKey, noAudience } from '@/lib/news-email';
import { newsProblemMessage } from '@/lib/news-ui';

/** audienceKey's of a year's members. */
const YEAR = 'year:';

export type EmailCountState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; count: NewsEmailCount };

/**
 * Who the e-mail would reach now (core counts them): the version's own audience, or `audience`
 * (null while none is chosen). An answer for an audience no longer chosen is never shown.
 *
 * `own` is the audience core holds for the version. While `audience` is still that one, the
 * version's own is asked for: core lets a person count an audience they may not choose (YK's)
 * only that way, and the same Teams in another order are another audience to it.
 */
export function useEmailCount(
  newsId: string | null | undefined,
  version: 'latest' | 'pending',
  audience?: NewsEmailAudience | null,
  own?: NewsEmailAudience | null,
  wait = 0,
): { state: EmailCountState; retry: () => void } {
  const [attempt, setAttempt] = useState(0);
  const [held, setHeld] = useState<{ key: string; state: EmailCountState } | null>(null);
  const chosen = audience === undefined ? 'own' : noAudience(audience) ? '' : audienceKey(audience);
  // Read as the count is asked for: a save that makes the chosen audience core's asks nothing anew
  const ownKey = useRef('');
  ownKey.current = audienceKey(own);
  const key = newsId && chosen ? `${newsId} ${version} ${chosen} ${attempt}` : '';

  useEffect(() => {
    if (!key || !newsId) return undefined;
    let cancelled = false;
    const asked =
      chosen === 'own'
        ? undefined
        : chosen === 'all'
          ? { all: true }
          : chosen.startsWith(YEAR)
            ? { yearMembers: true, seasonId: chosen.slice(YEAR.length) }
            : { teamIds: chosen.split(',') };
    const timer = window.setTimeout(() => {
      void Promise.resolve()
        .then(async () => {
          if (asked && ownKey.current === chosen) {
            const held = await newsApi.emailCount(newsId, version);
            // The version changed meanwhile: the chosen audience is another one now
            if (audienceKey(held.audience) === chosen) return held;
          }
          return newsApi.emailCount(newsId, version, asked);
        })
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
