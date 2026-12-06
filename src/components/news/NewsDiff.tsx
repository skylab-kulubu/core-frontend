'use client';

import { useEffect, useState } from 'react';
import { newsApi, type NewsDiff as NewsDiffData } from '@/lib/api/news';
import { diffFieldName, diffValueText, newsProblemMessage } from '@/lib/news-ui';
import { TEXT_SECONDARY } from '@/lib/ui/type-scale';

/** Fields a reader of the diff gains nothing from: ids the names beside them already say. */
const HIDDEN = new Set(['bodyImages']);

/**
 * Two versions of a News side by side, field by field (core's diff of their terms: what
 * readers got or would get), and whether the change between them needs YK: a narrowing
 * goes out without approval, anything else waits for it (spec §7.3).
 */
export function NewsDiff({
  newsId,
  from,
  to,
  surfaceName,
}: {
  newsId: string;
  from: number;
  to: number;
  surfaceName?: (key: string) => string;
}) {
  const [diff, setDiff] = useState<NewsDiffData | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setDiff(null);
    setError(null);
    newsApi
      .diff(newsId, from, to)
      .then((answer) => {
        if (!cancelled) setDiff(answer);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(newsProblemMessage(err, 'Fark okunamadı'));
      });
    return () => {
      cancelled = true;
    };
  }, [newsId, from, to]);

  if (error)
    return (
      <p role="alert" className={`text-destructive ${TEXT_SECONDARY}`}>
        {error}
      </p>
    );
  if (!diff)
    return <p className={`text-subtle-foreground ${TEXT_SECONDARY}`}>Fark hazırlanıyor…</p>;

  const changes = diff.changes.filter((change) => !HIDDEN.has(change.field));
  if (!changes.length) {
    return (
      <p className={`text-secondary-foreground ${TEXT_SECONDARY}`}>
        Sürüm {from} ile sürüm {to} okuyucuya aynı görünüyor.
      </p>
    );
  }
  const expansive = diff.classification.expansive.filter((field) => !HIDDEN.has(field));
  return (
    <div className="flex flex-col gap-3">
      <p className={`text-secondary-foreground ${TEXT_SECONDARY}`}>
        {expansive.length
          ? `YK onayı gerektiren değişiklik: ${expansive.map(diffFieldName).join(', ')}.`
          : 'Yalnız görünürlüğü azaltan değişiklik; onay gerektirmez.'}
      </p>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[32rem] border-collapse text-left text-sm">
          <caption className="sr-only">
            Sürüm {from} ile sürüm {to} arasındaki farklar
          </caption>
          <thead>
            <tr className={`text-muted-foreground ${TEXT_SECONDARY}`}>
              <th scope="col" className="w-32 py-1.5 pr-3 font-medium">
                Alan
              </th>
              <th scope="col" className="py-1.5 pr-3 font-medium">
                Sürüm {from}
              </th>
              <th scope="col" className="py-1.5 font-medium">
                Sürüm {to}
              </th>
            </tr>
          </thead>
          <tbody>
            {changes.map((change) => (
              <tr key={change.field} className="border-border-subtle border-t align-top">
                <th scope="row" className="text-foreground py-2 pr-3 font-medium">
                  {diffFieldName(change.field)}
                </th>
                <td className="text-secondary-foreground py-2 pr-3 break-words">
                  {diffValueText(change.field, change.from, surfaceName)}
                </td>
                <td className="text-foreground py-2 break-words">
                  {diffValueText(change.field, change.to, surfaceName)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
