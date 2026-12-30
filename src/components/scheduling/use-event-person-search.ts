import { cappedNote, usePersonSearch } from '@/components/identity/use-person-search';
import { identityApi } from '@/lib/api/identity';
import { ASSIGNABLE_USERS_LIMIT, ticketsApi } from '@/lib/api/tickets';
import { useAppCan } from '@/lib/use-app-can';

/**
 * The people an event's pickers offer (Kapı görevlisi, Ortak kişi). Whom core lets read the club's
 * users (ADMIN, YK, `users:read`) searches all of them. core refuses that to a Leader; they search
 * the people of this event's "Katılımcı ekle", at most ASSIGNABLE_USERS_LIMIT an answer (`note` says so). That one is open to YK too, so
 * it also serves while core's capabilities are on their way or could not be read.
 */
export function useEventPersonSearch(eventId: string, open: boolean, query: string) {
  const readsUsers = useAppCan(false)('user.read');
  const search = usePersonSearch(open, query, (q) =>
    readsUsers ? identityApi.searchPeople(q) : ticketsApi.listAssignableUsers(eventId, q),
  );
  const note = readsUsers ? undefined : cappedNote(search.people.length, ASSIGNABLE_USERS_LIMIT);
  return { ...search, note };
}
