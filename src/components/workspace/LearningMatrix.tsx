'use client';

import { cn } from '@skylab-kulubu/skylcn-ui';
import { Check } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ObjectCard } from '@/components/chrome/object-page/ObjectPage';
import { EmptyState } from '@/components/chrome/PageState';
import { Select } from '@/components/chrome/Select';
import { learningApi, type Course, type CourseProgress } from '@/lib/api/workspace-learning';
import type { TeamRef } from '@/lib/api/workspaces';
import { dayText, learningProblemMessage } from '@/lib/team-learning';
import { dateLabel, lineName, workspaceTeamName } from '@/lib/team-workspace';
import { STICKY_CELL } from '@/lib/ui/sticky-cell';
import { TEXT_SECONDARY } from '@/lib/ui/type-scale';

function percent(rate: number | null): string {
  return rate === null ? '—' : `%${Math.round(rate * 100)}`;
}

/** The person by name, and why they are not counted when they are not. */
function Person({ line }: { line: CourseProgress['people'][number] }) {
  const aside = line.former ? 'Ayrıldı' : line.expected ? null : 'Sayılmıyor';
  return (
    <>
      <span className="text-foreground block truncate">{lineName({ ...line, erased: false })}</span>
      {aside ? <span className="text-subtle-foreground block text-xs">{aside}</span> : null}
    </>
  );
}

/**
 * Who completed which module: a row per person, a column per module (its number in the course),
 * the person's rate at the end and the module's count at the foot. `version` reads it again.
 */
export function LearningMatrix({
  teamId,
  course,
  scopes,
  version,
}: {
  teamId: string;
  course: Pick<Course, 'id'>;
  scopes: { whole: boolean; subs: readonly TeamRef[] };
  version: unknown;
}) {
  const [scope, setScope] = useState(scopes.whole ? '' : (scopes.subs[0]?.id ?? ''));
  const [progress, setProgress] = useState<CourseProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const round = useRef(0);

  const load = useCallback(async () => {
    const mine = ++round.current;
    try {
      const answer = await learningApi.progress(teamId, course.id, scope || undefined);
      if (mine !== round.current) return;
      setProgress(answer);
      setError(null);
    } catch (cause) {
      if (mine === round.current) setError(learningProblemMessage(cause, 'İlerleme yüklenemedi'));
    }
  }, [teamId, course.id, scope]);

  useEffect(() => {
    void load();
  }, [load, version]);

  const choices = scopes.subs.length + Number(scopes.whole);
  return (
    <ObjectCard
      title="Üye × modül"
      action={
        choices > 1 ? (
          <Select
            size="sm"
            className="w-40"
            aria-label="Alt ekip"
            value={scope}
            onChange={(event) => setScope(event.target.value)}
          >
            {scopes.whole ? <option value="">Hepsi</option> : null}
            {scopes.subs.map((sub) => (
              <option key={sub.id} value={sub.id}>
                {workspaceTeamName(sub)}
              </option>
            ))}
          </Select>
        ) : undefined
      }
    >
      {error ? (
        <EmptyState kind="failed" title={error} onRetry={() => void load()} />
      ) : !progress ? (
        <p className={cn('text-muted-foreground', TEXT_SECONDARY)}>Yükleniyor…</p>
      ) : !progress.people.length ? (
        <p className={cn('text-subtle-foreground', TEXT_SECONDARY)}>Bu kapsamda kimse yok.</p>
      ) : (
        <div
          // Scrolled with the arrow keys: its cells hold nothing to focus
          role="region"
          aria-label="Üye × modül tablosu"
          tabIndex={0}
          className="focus-visible:ring-ring relative min-w-0 overflow-x-auto rounded-sm outline-hidden focus-visible:ring-2"
        >
          <table className={cn('w-full border-collapse', TEXT_SECONDARY)}>
            <caption className="sr-only">Üyelerin tamamladığı modüller</caption>
            <thead>
              <tr className="text-subtle-foreground">
                <th scope="col" className={cn(STICKY_CELL, 'py-1 pr-3 text-left')}>
                  <span className="font-medium">Üye</span>
                </th>
                {progress.modules.map((row) => (
                  <th
                    key={row.id}
                    scope="col"
                    title={[row.title, row.startsOn && dayText(row.startsOn)]
                      .filter(Boolean)
                      .join(', ')}
                    className="px-1 py-1 text-center font-normal tabular-nums"
                  >
                    {row.position}
                    <span className="sr-only">. {row.title}</span>
                  </th>
                ))}
                <th scope="col" className="py-1 pl-3 text-right font-medium">
                  Oran
                </th>
              </tr>
            </thead>
            <tbody>
              {progress.people.map((line) => (
                <tr key={line.userId} className="border-border-subtle border-t">
                  <th
                    scope="row"
                    className={cn(
                      STICKY_CELL,
                      'max-w-32 py-1.5 pr-3 text-left font-normal sm:max-w-56',
                    )}
                  >
                    <Person line={line} />
                  </th>
                  {progress.modules.map((row) => {
                    const done = line.modules[row.id];
                    return (
                      <td key={row.id} className="px-1 py-1.5 text-center">
                        {done ? (
                          <span title={dateLabel(done.completedAt)}>
                            <Check aria-hidden className="text-success inline size-4" />
                            <span className="sr-only">Tamamladı</span>
                          </span>
                        ) : (
                          <>
                            <span aria-hidden className="text-subtle-foreground">
                              –
                            </span>
                            <span className="sr-only">Tamamlamadı</span>
                          </>
                        )}
                      </td>
                    );
                  })}
                  <td className="text-foreground py-1.5 pl-3 text-right tabular-nums">
                    {percent(line.rate)}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-border-subtle text-muted-foreground border-t">
                <th scope="row" className={cn(STICKY_CELL, 'py-1.5 pr-3 text-left font-normal')}>
                  Tamamlayan
                </th>
                {progress.modules.map((row) => (
                  <td
                    key={row.id}
                    title={row.others ? `Sayılmayan: ${row.others}` : undefined}
                    className="px-1 py-1.5 text-center tabular-nums"
                  >
                    {row.completed}/{row.total}
                  </td>
                ))}
                <td />
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </ObjectCard>
  );
}
