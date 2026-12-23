'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { workspacesApi, type Poll, type VoteValue } from '@/lib/api/workspaces';
import { applyVote, keepOrder, pollProblemMessage, pollsAreOff } from '@/lib/team-polls';

/** Closer than this, the page reads core again when the poll closes; a longer wait is a return's. */
const WATCH_CLOSE_MS = 24 * 3_600_000;

type Waiting = { key: number; optionId: string; value: VoteValue };

/**
 * One poll, with votes that show at once. Reads and votes go to core one after another, so a late
 * answer never brings an older state back; what is shown is core's last answer with the votes
 * still on their way over it. A refused vote is only taken off: the choice before it shows again,
 * and the poll is read once more, since an answer lost on the network may have been written.
 * Votes still waiting would go with the tab: the browser asks before it closes.
 */
export function usePoll(teamId: string, pollId: string) {
  const [read, setRead] = useState<Poll | null>(null);
  const [waiting, setWaiting] = useState<Waiting[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [voteError, setVoteError] = useState<string | null>(null);
  const line = useRef<Promise<void>>(Promise.resolve());
  const keys = useRef(0);

  const voting = waiting.length > 0;
  useEffect(() => {
    if (!voting) return;
    const ask = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      // Older browsers ask only when returnValue is set
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', ask);
    return () => window.removeEventListener('beforeunload', ask);
  }, [voting]);

  const enqueue = useCallback((job: () => Promise<void>) => {
    line.current = line.current.then(job, job);
    return line.current;
  }, []);

  /** Reads the poll again and answers it, or null when it could not be read. */
  const load = useCallback(async (): Promise<Poll | null> => {
    let answer: Poll | null = null;
    await enqueue(async () => {
      if (!teamId) return;
      try {
        answer = await workspacesApi.getPoll(teamId, pollId);
        setRead(answer);
        setError(null);
      } catch (cause) {
        setError(pollProblemMessage(cause, 'Oylama yüklenemedi'));
      }
    });
    return answer;
  }, [teamId, pollId, enqueue]);

  useEffect(() => {
    void load();
  }, [load]);

  const closesAt = read?.status === 'open' && !read.archivedAt ? read.closesAt : null;
  useEffect(() => {
    if (!closesAt) return;
    const left = new Date(closesAt).getTime() - Date.now();
    if (left > WATCH_CLOSE_MS) return;
    // A clock ahead of core's reads an open poll again: not more than twice a minute
    const timer = setTimeout(() => void load(), left > 0 ? left + 1000 : 30_000);
    return () => clearTimeout(timer);
  }, [closesAt, read, load]);

  const vote = useCallback(
    (optionId: string, value: VoteValue) => {
      const key = ++keys.current;
      setVoteError(null);
      setWaiting((votes) => [...votes, { key, optionId, value }]);
      const done = () => setWaiting((votes) => votes.filter((row) => row.key !== key));
      void enqueue(async () => {
        try {
          const answer = await workspacesApi.vote(teamId, pollId, optionId, value);
          setRead((shown) => (shown ? keepOrder(shown.options, answer) : answer));
        } catch (cause) {
          setVoteError(pollProblemMessage(cause, 'Oyun kaydedilemedi'));
          void load();
        }
        done();
      });
    },
    [teamId, pollId, enqueue, load],
  );

  const poll = useMemo(
    () => read && waiting.reduce((shown, row) => applyVote(shown, row.optionId, row.value), read),
    [read, waiting],
  );
  return { poll, error, voteError, load, replace: setRead, vote };
}

/** Whether this core has polls: false until it answers, and with one that has none (404). */
export function useHasPolls(teamId: string, enabled: boolean): boolean {
  const [has, setHas] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    workspacesApi
      .listPolls(teamId, { status: 'open' })
      .then(() => live && setHas(true))
      .catch((cause) => live && setHas(!pollsAreOff(cause)));
    return () => {
      live = false;
    };
  }, [teamId, enabled]);
  return has;
}
