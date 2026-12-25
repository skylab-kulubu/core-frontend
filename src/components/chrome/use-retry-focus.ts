'use client';

import { useCallback, useEffect, useState } from 'react';
import { useFocusAfterRetry } from '@/components/modules/use-focus-after-retry';

/**
 * "Tekrar dene" goes away once its list is read. The keyboard then goes on from `place` (what holds
 * the list, with `tabIndex={-1}`), not from the top of the page; a read that fails again leaves it
 * on the button.
 */
export function useRetryFocus() {
  const { place, ask, arrived } = useFocusAfterRetry();
  const [reads, setReads] = useState(0);
  useEffect(() => {
    if (reads) arrived();
  }, [reads, arrived]);
  const retry = useCallback(
    (read: () => Promise<unknown>) =>
      void ask(async () => {
        await read();
        setReads((n) => n + 1);
      }),
    [ask],
  );
  return { place, retry };
}
