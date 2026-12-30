import { isoToIstanbulLocal, istanbulLocalToIso } from '@/lib/team-workspace';

/** A form's day and time as an instant: the club's clock, whatever zone the browser is in. */
export function toRfc3339(local: string): string | undefined {
  return istanbulLocalToIso(local.trim());
}

/** An instant as a form's day and time, on the club's clock. */
export function toDatetimeLocal(iso?: string | null): string {
  return iso ? isoToIstanbulLocal(iso) : '';
}
