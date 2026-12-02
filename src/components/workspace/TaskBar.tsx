import { cn } from '@skylab-kulubu/skylcn-ui';
import type { TaskCounts } from '@/lib/api/workspaces';
import { TASK_BAR } from '@/lib/team-tasks';
import { TEXT_SECONDARY } from '@/lib/ui/type-scale';

/**
 * A task's assignments in one bar, a part per state (Kabul edildi, Değerlendirme bekliyor, Geç
 * teslim, Düzeltme istendi, Eksik, Atandı, Muaf); with `legend` the states and their counts
 * under it. Its name says the counts, so the colours are not the only telling.
 */
export function TaskBar({
  counts,
  legend = false,
  className,
}: {
  counts: Partial<TaskCounts>;
  legend?: boolean;
  className?: string;
}) {
  const parts = TASK_BAR.map((part) => ({ ...part, count: counts[part.state] ?? 0 })).filter(
    (part) => part.count > 0,
  );
  const total = parts.reduce((sum, part) => sum + part.count, 0);
  const words = parts.map((part) => `${part.label} ${part.count}`).join(', ');
  return (
    <div className={cn('flex min-w-0 flex-col gap-2', className)}>
      <div
        role="img"
        aria-label={total ? words : 'Atanan yok'}
        className="bg-border-subtle flex h-1.5 w-full overflow-hidden rounded-full"
      >
        {parts.map((part) => (
          <span
            key={part.state}
            className={cn('h-full', part.tone)}
            style={{ width: `${(part.count / total) * 100}%` }}
          />
        ))}
      </div>
      {legend && total ? (
        <ul
          aria-hidden
          className={cn('text-muted-foreground flex flex-wrap gap-x-4 gap-y-1', TEXT_SECONDARY)}
        >
          {parts.map((part) => (
            <li key={part.state} className="inline-flex items-center gap-1.5">
              <span className={cn('size-2 rounded-xs', part.tone)} />
              {part.label}
              <span className="text-subtle-foreground tabular-nums">
                {part.count} · %{Math.round((part.count / total) * 100)}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
