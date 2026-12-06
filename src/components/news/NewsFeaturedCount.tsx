'use client';

import { cn } from '@skylab-kulubu/skylcn-ui';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { newsApi, type NewsFeaturedList } from '@/lib/api/news';
import { featuredCountText, newsBase } from '@/lib/news-ui';
import { TEXT_SECONDARY } from '@/lib/ui/type-scale';

/**
 * The featuring limit beside YK's featuring date: "Öne çıkan: 5'ten 3'ü dolu" (core GET
 * /v1/news/featured), this record left out. When all are taken it names them, so YK can open one
 * and end its featuring (Kısıtla). Nothing when core cannot answer.
 */
export function NewsFeaturedCount({ newsId }: { newsId?: string | null }) {
  const [list, setList] = useState<NewsFeaturedList | null>(null);
  useEffect(() => {
    let cancelled = false;
    void Promise.resolve()
      .then(() => newsApi.featured())
      .then((answer) => {
        if (!cancelled && answer) setList(answer);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);
  const text = featuredCountText(list, newsId);
  if (!list || !text) return null;
  const others = list.items.filter((item) => item.id !== newsId);
  const full = others.length >= list.limit;
  return (
    <div className={cn('-mt-2 space-y-1', TEXT_SECONDARY)} aria-live="polite">
      <p className={full ? 'text-warning' : 'text-subtle-foreground'}>{text}</p>
      {full ? (
        <ul className="text-subtle-foreground list-disc space-y-0.5 pl-5">
          {others.map((item) => (
            <li key={item.id}>
              <Link href={`${newsBase(item.kind)}/${item.id}`} className="underline">
                {item.title || 'Başlıksız'}
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
