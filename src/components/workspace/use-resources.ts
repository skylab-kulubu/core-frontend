'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { learningApi, type Resource } from '@/lib/api/workspace-learning';
import { learningIsOff } from '@/lib/team-learning';
import { anyScanning, resourceProblemMessage } from '@/lib/team-resources';
import { useRefreshOnReturn } from '@/lib/use-refresh-on-return';

/** While a file is being scanned, it is read again this often. */
export const SCAN_POLL_MS = 10_000;

/** Reads again until no file among `rows` is being scanned; `load` is the same between renders. */
export function useScanPoll(
  rows: readonly Pick<Resource, 'file'>[] | null,
  load: () => Promise<void>,
) {
  const scanning = anyScanning(rows);
  useEffect(() => {
    if (!scanning) return;
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') void load();
    }, SCAN_POLL_MS);
    return () => clearInterval(timer);
  }, [scanning, load]);
}

/** The Team's resources that match `query`, the archived ones the reader may see with them. */
export function useResources(teamId: string, query: string) {
  const [rows, setRows] = useState<Resource[] | null>(null);
  const [off, setOff] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const round = useRef(0);

  const load = useCallback(async () => {
    if (!teamId) return;
    const mine = ++round.current;
    try {
      const answer = await learningApi.resources(teamId, { q: query, archived: true });
      // A slower answer to an earlier search is not shown over a later one's
      if (mine !== round.current) return;
      setRows(answer);
      setOff(false);
      setError(null);
    } catch (cause) {
      if (mine !== round.current) return;
      setOff(learningIsOff(cause));
      setError(resourceProblemMessage(cause, 'Kaynaklar yüklenemedi'));
    }
  }, [teamId, query]);

  useEffect(() => {
    void load();
  }, [load]);
  useRefreshOnReturn(() => void load());

  useScanPoll(rows, load);

  return { rows, off, error, load };
}
