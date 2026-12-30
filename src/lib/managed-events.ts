import { eventsApi } from '@/lib/api/events';
import { OPEN_REFRESH_INTERVAL_MS } from '@/lib/use-refresh-on-return';

const KEPT_KEY = 'skylab.admin.manages-events';

type Kept = { userId: string; manages: boolean; at: number };

/** core's last answer in this tab, while it is young; none for another person or an old one. */
function kept(userId: string): boolean | undefined {
  try {
    const answer = JSON.parse(window.sessionStorage.getItem(KEPT_KEY) ?? 'null') as Kept | null;
    const age = Date.now() - (answer?.at ?? 0);
    if (answer?.userId !== userId || age < 0 || age >= OPEN_REFRESH_INTERVAL_MS) return undefined;
    return answer.manages;
  } catch {
    return undefined;
  }
}

/**
 * Whether the person may edit any event, drafts included (core docs/co-organizers.md,
 * `?managed=true`): a Co-organizer person, or a member of a team whose every member manages an
 * event, whom no group of theirs tells. core decides every event of the club for it, so the tab
 * keeps the answer five minutes and a page load asks nothing. The read is the one Etkinlikler
 * opens with, so whoever lands there shares it (core-read-cache).
 */
export async function managesEvents(userId: string): Promise<boolean> {
  const known = kept(userId);
  if (known !== undefined) return known;
  const rows = await eventsApi.list(undefined, undefined, { drafts: true, managed: true });
  const answer: Kept = { userId, manages: rows.length > 0, at: Date.now() };
  try {
    window.sessionStorage.setItem(KEPT_KEY, JSON.stringify(answer));
  } catch {
    // Without storage the next page load asks again
  }
  return answer.manages;
}
