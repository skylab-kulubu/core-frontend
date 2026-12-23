import { ProblemError } from '@/lib/api/core';

/** How many of a bulk command's requests run at once for whoever holds core's group.write. */
export const ASKED_AT_ONCE = 4;

/** How many people a sentence names before it counts the rest. */
const NAMED_MOST = 3;

/** core answers nobody for now: no connection, no session, or the write budget is spent. */
function stops(error: unknown): boolean {
  return !(error instanceof ProblemError) || error.status === 401 || error.status === 429;
}

/**
 * Sends a bulk command's requests, one per id, at most `limit` in flight. A refused one does not
 * hold up the others; once core answers nobody, the ones not yet asked for are left with the same
 * reason. `answered` runs after each request.
 */
export async function askEach(
  ids: readonly string[],
  limit: number,
  ask: (id: string) => Promise<unknown>,
  answered: () => void = () => {},
): Promise<{ done: string[]; refused: Map<string, unknown> }> {
  const done: string[] = [];
  const refused = new Map<string, unknown>();
  let next = 0;
  let stopped: { error: unknown } | null = null;
  const worker = async () => {
    while (next < ids.length) {
      const id = ids[next]!;
      next += 1;
      if (stopped) {
        refused.set(id, stopped.error);
        continue;
      }
      try {
        await ask(id);
        done.push(id);
      } catch (error) {
        refused.set(id, error);
        if (stops(error)) stopped = { error };
      }
      answered();
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, ids.length) }, worker));
  return { done, refused };
}

/** "Ada L, Cem D, Ece K ve 2 kişi daha" */
export function nameList(people: readonly string[]): string {
  const rest = people.length - NAMED_MOST;
  return rest > 0
    ? `${people.slice(0, NAMED_MOST).join(', ')} ve ${rest} kişi daha`
    : people.join(', ');
}

/** The refused ones by reason: "Ada L, Cem D: Bu işlem için yetkin yok." */
export function refusedByReason(
  people: readonly { id: string; name: string }[],
  reasons: ReadonlyMap<string, string>,
): string {
  const byReason = new Map<string, string[]>();
  for (const { id, name } of people) {
    const reason = reasons.get(id);
    if (reason) byReason.set(reason, [...(byReason.get(reason) ?? []), name]);
  }
  return [...byReason].map(([reason, who]) => `${nameList(who)}: ${reason}`).join(' ');
}
