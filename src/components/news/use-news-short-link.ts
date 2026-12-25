'use client';

import { useCallback, useEffect, useState } from 'react';
import { ProblemError } from '@/lib/api/core';
import { newsShortLinkApi, type NewsShortLink } from '@/lib/api/news-short-link';

type Answer =
  | { status: 'ready'; link: NewsShortLink; made?: boolean }
  /**
   * `none`: nobody opened one yet; `nowhere`: the News has no page to go to; `older`: core has no
   * such route.
   */
  | { status: 'reading' | 'none' | 'nowhere' | 'older' | 'failed' };

async function read(newsId: string): Promise<Answer> {
  try {
    return { status: 'ready', link: await newsShortLinkApi.get(newsId) };
  } catch (error) {
    if (!(error instanceof ProblemError)) return { status: 'failed' };
    if (error.code === 'news_no_short_link') return { status: 'none' };
    if (error.status === 404) return { status: 'older' };
    return { status: error.status === 409 ? 'nowhere' : 'failed' };
  }
}

export type SharedLink = Answer & { retry: () => Promise<void>; open: () => Promise<void> };

/**
 * The Short link everyone shares a News with; `newsId` is null for one that was never published.
 * Reading it opens none: `open` does.
 */
export function useNewsShortLink(newsId: string | null): SharedLink {
  const [answer, setAnswer] = useState<Answer>({ status: newsId ? 'reading' : 'nowhere' });
  const retry = useCallback(async () => {
    if (newsId) setAnswer(await read(newsId));
  }, [newsId]);
  useEffect(() => {
    void retry();
  }, [retry]);
  const open = useCallback(async () => {
    if (newsId)
      setAnswer({ status: 'ready', link: await newsShortLinkApi.open(newsId), made: true });
  }, [newsId]);
  return { ...answer, retry, open };
}
