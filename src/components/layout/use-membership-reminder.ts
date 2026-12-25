'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ProblemError } from '@/lib/api/core';
import { membershipsApi } from '@/lib/api/memberships';
import { useCapabilities } from '@/lib/capabilities-context';
import { reminderFrom, type MembershipReminder } from '@/lib/own-membership';
import { useRefreshOnReturn } from '@/lib/use-refresh-on-return';

/** Someone moving from page to page asks at most this often. */
export const REMINDER_ASK_GAP_MS = 10_000;

/**
 * Whether the person is to be reminded of this year's fee. Asked beside the page, so no page
 * waits for it; a core that does not answer reminds of nothing. Whoever has nothing to pay is
 * asked about once. With the reminder up, or no answer yet, it is asked again on another page and
 * on coming back to the tab, so a payment recorded meanwhile takes the reminder away.
 */
export function useMembershipReminder(pathname: string): MembershipReminder | null {
  const capabilities = useCapabilities();
  // An older core sends no such key and has no such route
  const has = capabilities.status === 'ready' && 'membership.read' in (capabilities.data.can ?? {});
  const [reminder, setReminder] = useState<MembershipReminder | null>(null);
  const askedAt = useRef(0);
  const settled = useRef(false);
  const request = useRef<AbortController | null>(null);

  const ask = useCallback(async () => {
    if (settled.current || Date.now() - askedAt.current < REMINDER_ASK_GAP_MS) return;
    askedAt.current = Date.now();
    request.current?.abort();
    const { signal } = (request.current = new AbortController());
    let next: MembershipReminder | null = null;
    let answered = true;
    try {
      next = reminderFrom(await membershipsApi.mine(signal));
    } catch (error) {
      // 404: the memberships are off
      answered = error instanceof ProblemError && [403, 404].includes(error.status);
    }
    if (signal.aborted) return;
    settled.current = answered && next === null;
    setReminder(next);
  }, []);

  useEffect(() => {
    if (has) void ask();
  }, [has, pathname, ask]);
  useRefreshOnReturn(() => void ask(), has);

  useEffect(
    () => () => {
      request.current?.abort();
      askedAt.current = 0;
    },
    [],
  );

  return reminder;
}
