'use client';

import { useEffect, useState } from 'react';
import { shellApi, type ShellApp } from '@/lib/api/shell';
import { shellAnswerFrom, type ShellAnswer } from '@/lib/shell-apps';

/** How long a person's apps are reused (core sends `Cache-Control: private, max-age=60`). */
export const SHELL_TTL_MS = 60_000;
/**
 * How long a failed read, or an incomplete answer, is reused before core is asked again; twice as
 * long after each further one, up to SHELL_TTL_MS.
 */
export const SHELL_FAILURE_TTL_MS = 10_000;

type Kept = {
  expires: number;
  read: Promise<ShellAnswer | null>;
  /** The read's answer once it is in (`undefined` while it runs), for a sidebar drawn again. */
  answer?: ShellAnswer | null;
  /** Reads in a row, this one included, that core did not answer whole. */
  failures: number;
};

// One read per person a minute, in the page's memory, shared by every sidebar drawn meanwhile
const kept = new Map<string, Kept>();

/** Drops every kept answer: the next read asks core again. */
export function forgetShellApps(): void {
  kept.clear();
}

type Hear = (answer: ShellAnswer) => void;
const listeners = new Set<{ userId: string; hear: Hear }>();

/** Calls `hear` with every answer core gives for the person, whoever asked; returns the way out. */
function onShellAnswer(userId: string, hear: Hear): () => void {
  const listener = { userId, hear };
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The person's apps from core, the kept read's within its minute; null when core did not answer. */
export function readShellApps(userId: string, now = Date.now()): Promise<ShellAnswer | null> {
  const hit = kept.get(userId);
  if (hit && hit.expires > now) return hit.read;
  for (const [key, entry] of kept) if (entry.expires <= now) kept.delete(key);
  const entry: Kept = {
    expires: now + SHELL_TTL_MS,
    read: shellApi.get().then(shellAnswerFrom, () => null),
    failures: 0,
  };
  kept.set(userId, entry);
  void entry.read.then((answer) => {
    entry.answer = answer;
    if (!answer || answer.incomplete) {
      entry.failures = (hit?.failures ?? 0) + 1;
      entry.expires =
        Date.now() + Math.min(SHELL_FAILURE_TTL_MS * 2 ** (entry.failures - 1), SHELL_TTL_MS);
    }
    if (!answer) return;
    for (const listener of [...listeners]) if (listener.userId === userId) listener.hear(answer);
  });
  return entry.read;
}

/**
 * Calls `hear` with every answer core gives for the person and, while core does not answer or not
 * completely, asks again as each failed read runs out; a hidden tab asks once it is shown again.
 * Returns the way out.
 */
export function followShellApps(userId: string, hear: Hear): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let current = true;
  let waiting = false;
  const ask = async () => {
    const answer = await readShellApps(userId);
    if (!current) return;
    // A kept answer was heard before this one was listening
    if (answer) hear(answer);
    if (answer && !answer.incomplete) return;
    timer = setTimeout(askShown, Math.max(0, (kept.get(userId)?.expires ?? 0) - Date.now()));
  };
  const askShown = () => {
    waiting = document.hidden;
    if (!waiting) void ask();
  };
  const onVisibility = () => {
    if (waiting) askShown();
  };
  document.addEventListener('visibilitychange', onVisibility);
  const stopHearing = onShellAnswer(userId, hear);
  void ask();
  return () => {
    current = false;
    clearTimeout(timer);
    document.removeEventListener('visibilitychange', onVisibility);
    stopHearing();
  };
}

function keptAnswer(userId: string | undefined): ShellAnswer | null {
  if (!userId) return null;
  const hit = kept.get(userId);
  return hit && hit.expires > Date.now() ? (hit.answer ?? null) : null;
}

/**
 * What to show after `answer`: the same object when nothing changed, so that nothing drawn from it
 * is drawn again; and an incomplete answer takes no app away.
 */
function next(shown: ShellAnswer | null, answer: ShellAnswer): ShellAnswer {
  if (!shown) return answer;
  const listed = new Set(answer.apps.map((app) => app.id));
  if (answer.incomplete && shown.apps.some((app) => !listed.has(app.id))) return shown;
  return JSON.stringify(shown.apps) === JSON.stringify(answer.apps) ? shown : answer;
}

/**
 * The apps core lists for the signed-in person (GET /v1/users/me/shell), read once a minute at
 * most; null until core answers (the switcher then keeps the consoles of before, shell-apps.ts).
 * While core does not answer, or not completely, it is asked again (followShellApps).
 */
export function useShellApps(userId: string | undefined): ShellApp[] | null {
  const [shown, setShown] = useState<{ userId?: string; answer: ShellAnswer | null }>(() => ({
    userId,
    answer: keptAnswer(userId),
  }));

  useEffect(() => {
    if (!userId) return;
    return followShellApps(userId, (answer) =>
      setShown((now) => {
        const before = now.userId === userId ? now.answer : null;
        const after = next(before, answer);
        return after === before ? now : { userId, answer: after };
      }),
    );
  }, [userId]);

  return (shown.userId === userId ? shown.answer : keptAnswer(userId))?.apps ?? null;
}
