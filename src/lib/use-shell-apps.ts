'use client';

import { useEffect, useState } from 'react';
import { shellApi, type ShellApp } from '@/lib/api/shell';
import { shellAnswerFrom, type ShellAnswer } from '@/lib/shell-apps';

/** How long a person's apps are reused (core sends `Cache-Control: private, max-age=60`). */
export const SHELL_TTL_MS = 60_000;
/** How long a failed read, or an incomplete answer, is reused before core is asked again. */
export const SHELL_FAILURE_TTL_MS = 10_000;

type Kept = {
  expires: number;
  read: Promise<ShellAnswer | null>;
  /** The read's answer once it is in (`undefined` while it runs), for a sidebar drawn again. */
  answer?: ShellAnswer | null;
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
export function onShellAnswer(userId: string, hear: Hear): () => void {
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
  };
  kept.set(userId, entry);
  void entry.read.then((answer) => {
    entry.answer = answer;
    if (!answer || answer.incomplete) {
      entry.expires = Math.min(entry.expires, Date.now() + SHELL_FAILURE_TTL_MS);
    }
    if (!answer) return;
    for (const listener of [...listeners]) if (listener.userId === userId) listener.hear(answer);
  });
  return entry.read;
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
 * While core does not answer, or not completely, it is asked again as each failed read runs out.
 */
export function useShellApps(userId: string | undefined): ShellApp[] | null {
  const [shown, setShown] = useState<{ userId?: string; answer: ShellAnswer | null }>(() => ({
    userId,
    answer: keptAnswer(userId),
  }));

  useEffect(() => {
    if (!userId) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let current = true;
    const show = (answer: ShellAnswer) =>
      setShown((now) => {
        const before = now.userId === userId ? now.answer : null;
        const after = next(before, answer);
        return after === before ? now : { userId, answer: after };
      });
    const ask = async () => {
      const answer = await readShellApps(userId);
      if (!current) return;
      // A kept answer was heard before this one was listening
      if (answer) show(answer);
      if (!answer || answer.incomplete) timer = setTimeout(ask, SHELL_FAILURE_TTL_MS);
    };
    const stopHearing = onShellAnswer(userId, show);
    void ask();
    return () => {
      current = false;
      clearTimeout(timer);
      stopHearing();
    };
  }, [userId]);

  return (shown.userId === userId ? shown.answer : keptAnswer(userId))?.apps ?? null;
}
