'use client';

import { useEffect, useState } from 'react';
import { shellApi, type ShellApp } from '@/lib/api/shell';
import { shellAppsFrom } from '@/lib/shell-apps';

/** How long a person's apps are reused (core sends `Cache-Control: private, max-age=60`). */
export const SHELL_TTL_MS = 60_000;
/** How long a failed read is reused before core is asked again. */
export const SHELL_FAILURE_TTL_MS = 10_000;

type Kept = {
  expires: number;
  read: Promise<ShellApp[] | null>;
  /** The read's answer once it is in (`undefined` while it runs), for a sidebar drawn again. */
  answer?: ShellApp[] | null;
};

// One read per person a minute, in the page's memory, shared by every sidebar drawn meanwhile
const kept = new Map<string, Kept>();

/** Drops every kept answer: the next read asks core again. */
export function forgetShellApps(): void {
  kept.clear();
}

/** The person's apps from core, the kept read's within its minute; null when core did not answer. */
export function readShellApps(userId: string, now = Date.now()): Promise<ShellApp[] | null> {
  const hit = kept.get(userId);
  if (hit && hit.expires > now) return hit.read;
  for (const [key, entry] of kept) if (entry.expires <= now) kept.delete(key);
  const entry: Kept = {
    expires: now + SHELL_TTL_MS,
    read: shellApi.get().then(shellAppsFrom, () => null),
  };
  kept.set(userId, entry);
  void entry.read.then((apps) => {
    entry.answer = apps;
    if (apps === null) entry.expires = Math.min(entry.expires, Date.now() + SHELL_FAILURE_TTL_MS);
  });
  return entry.read;
}

function keptAnswer(userId: string | undefined): ShellApp[] | null {
  if (!userId) return null;
  const hit = kept.get(userId);
  return hit && hit.expires > Date.now() ? (hit.answer ?? null) : null;
}

/**
 * The apps core lists for the signed-in person (GET /v1/users/me/shell), read once a minute at
 * most; null until core answers and when it cannot be read (the switcher then keeps the consoles
 * of before, shell-apps.ts).
 */
export function useShellApps(userId: string | undefined): ShellApp[] | null {
  const [shown, setShown] = useState<{ userId?: string; apps: ShellApp[] | null }>(() => ({
    userId,
    apps: keptAnswer(userId),
  }));

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    readShellApps(userId).then((apps) => {
      if (cancelled) return;
      setShown((now) => (now.userId === userId && now.apps === apps ? now : { userId, apps }));
    });
    return () => {
      cancelled = true;
    };
  }, [userId]);

  return shown.userId === userId ? shown.apps : keptAnswer(userId);
}
