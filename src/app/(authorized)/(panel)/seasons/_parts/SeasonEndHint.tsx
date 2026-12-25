import { TEXT_SECONDARY } from '@/lib/ui/type-scale';

/** What the season's end does beyond the calendar: the management terms end with it. */
export function SeasonEndHint({ id }: { id: string }) {
  return (
    <p id={id} className={`text-subtle-foreground ${TEXT_SECONDARY}`}>
      Yönetim görevleri bu gün biter.
    </p>
  );
}
