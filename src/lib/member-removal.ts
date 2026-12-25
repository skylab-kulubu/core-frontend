import type { Group, Person, TeamLeader } from '@/lib/api/identity';
import { ASKED_AT_ONCE, askEach, nameList, refusedByReason } from '@/lib/ask-each';
import { personName } from '@/lib/group-page';
import { teamStructureMessage } from '@/lib/sub-teams';

/** How many removals run at once for whoever holds core's group.write. */
export const REMOVALS_AT_ONCE = ASKED_AT_ONCE;

/** Takes the people out, `limit` at a time (askEach). `answered` runs after each request. */
export async function removeEach(
  ids: readonly string[],
  limit: number,
  remove: (id: string) => Promise<unknown>,
  answered?: () => void,
): Promise<{ removed: string[]; refused: Map<string, unknown> }> {
  const { done, refused } = await askEach(ids, limit, remove, answered);
  return { removed: done, refused };
}

/**
 * Whether a person whose removal went unanswered is out, by the list read afterwards: no longer
 * on it, or on it from another Group. core takes a person out of the topmost Group they sit in,
 * so a Leader taken out of the Leader group is still listed as a member of the Team, and asking
 * again would take that membership too.
 */
export function isOut(person: Person, now: readonly Person[]): boolean {
  const listed = now.find((m) => m.id === person.id);
  return !listed || listed.sourceGroupPath !== person.sourceGroupPath;
}

/** Why core kept a member, in Turkish. */
export function removalProblem(error: unknown): string {
  return teamStructureMessage(error, 'Üye çıkarılamadı.');
}

/** The refused ones by reason: "Ada L, Cem D: Bu işlem için yetkin yok." */
export function refusalSummary(people: readonly Person[], reasons: ReadonlyMap<string, string>) {
  return refusedByReason(
    people.map((person) => ({ id: person.id, name: personName(person) })),
    reasons,
  );
}

/** Whether the Team has no Leader or Coordinator left: the page's list takes a person out of the Group they sit in. */
function leavesNoLeader(
  people: readonly Person[],
  group: Pick<Group, 'path'>,
  leaders: readonly TeamLeader[],
): boolean {
  return (
    leaders.length > 0 &&
    leaders.every((leader) =>
      people.some(
        (person) =>
          person.id === leader.id && person.sourceGroupPath === `${group.path}/${leader.kind}`,
      ),
    )
  );
}

/** The question before `people` leave the Group: who, what they lose, and what else goes with them. */
export function removalQuestion(
  people: readonly Person[],
  group: Pick<Group, 'name' | 'path'>,
  leaders: readonly TeamLeader[],
  readerId: string | undefined,
): { title: string; description: string } {
  const one = people.length === 1;
  return {
    title: `${one ? personName(people[0]!) : `${people.length} kişi`} ${group.name} grubundan çıkarılsın mı?`,
    description: [
      one ? '' : `${nameList(people.map(personName))}.`,
      people.some((person) => person.id === readerId)
        ? one
          ? 'Kendini çıkarıyorsun.'
          : 'Aralarında sen de varsın.'
        : '',
      leavesNoLeader(people, group, leaders) ? 'Ekibin lideri kalmaz.' : '',
      one
        ? 'Kişi bu grubun rollerini ve erişimlerini kaybeder. Bu ona e-postayla bildirilir.'
        : 'Bu grubun rollerini ve erişimlerini kaybederler. Bu onlara e-postayla bildirilir.',
      'Yönetim gruplarındaki değişiklik ayrıca yöneticilere bildirilir.',
    ]
      .filter(Boolean)
      .join(' '),
  };
}
