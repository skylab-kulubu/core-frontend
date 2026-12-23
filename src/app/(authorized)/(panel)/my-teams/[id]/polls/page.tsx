'use client';

import { DataListTitle, cn } from '@skylab-kulubu/skylcn-ui';
import { Plus, RefreshCw, Vote } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { DataList } from '@/components/chrome/DataList';
import { ListBody, useListFitsScreen } from '@/components/chrome/ListPage';
import { ListToolbar } from '@/components/chrome/ListToolbar';
import { Command, CommandBar } from '@/components/chrome/object-page/CommandBar';
import { EmptyState } from '@/components/chrome/PageState';
import { StatusChip } from '@/components/chrome/StatusChip';
import { PollDrawer } from '@/components/workspace/PollForms';
import {
  LeaveForTeamPage,
  WorkspaceSummaryNotice,
  useTeamWorkspace,
} from '@/components/workspace/TeamWorkspace';
import { workspacesApi, type Poll } from '@/lib/api/workspaces';
import {
  POLL_KIND_LABELS,
  hasVoted,
  pollChip,
  pollHref,
  pollProblemMessage,
  pollsAreOff,
  votedChip,
  votersText,
} from '@/lib/team-polls';
import { managesSomething, scopeLabel, shortWhen } from '@/lib/team-workspace';
import { TEXT_SECONDARY } from '@/lib/ui/type-scale';

type View = 'open' | 'closed' | 'archived';

/**
 * Oylamalar: the Team's idea boards and polls the reader may read, the open ones by when they
 * close and the closed ones the latest first. A manager opens one here and finds the archived.
 */
export default function PollsPage() {
  const workspace = useTeamWorkspace();
  const router = useRouter();
  const fits = useListFitsScreen();
  const [polls, setPolls] = useState<Poll[] | null>(null);
  const [off, setOff] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<View>('open');
  const [query, setQuery] = useState('');
  const [now, setNow] = useState(() => new Date());
  const [adding, setAdding] = useState(false);
  const teamId = workspace?.teamId ?? '';
  const summary = workspace?.summary ?? null;
  const manages = managesSomething(summary);

  const load = useCallback(async () => {
    if (!teamId) return;
    try {
      setPolls(await workspacesApi.listPolls(teamId, { archived: manages }));
      setNow(new Date());
      setOff(false);
      setError(null);
    } catch (cause) {
      setOff(pollsAreOff(cause));
      setError(pollProblemMessage(cause, 'Oylamalar yüklenemedi'));
    }
  }, [teamId, manages]);

  useEffect(() => {
    void load();
  }, [load]);

  const groups = useMemo(() => {
    const all = polls ?? [];
    const live = all.filter((poll) => !poll.archivedAt);
    return {
      open: live
        .filter((poll) => poll.status === 'open')
        .sort((a, b) => a.closesAt.localeCompare(b.closesAt)),
      closed: live.filter((poll) => poll.status === 'closed'),
      archived: all.filter((poll) => poll.archivedAt),
    };
  }, [polls]);

  if (!workspace) return <LeaveForTeamPage />;
  if (off) return <EmptyState kind="first-use" title="Oylama henüz açık değil" />;

  const q = query.trim().toLocaleLowerCase('tr-TR');
  const shown = groups[view].filter(
    (poll) => !q || poll.title.toLocaleLowerCase('tr-TR').includes(q),
  );
  const views: Array<{ value: View; label: string; count: number }> = [
    { value: 'open', label: 'Açık', count: groups.open.length },
    { value: 'closed', label: 'Kapanmış', count: groups.closed.length },
  ];
  if (groups.archived.length || view === 'archived') {
    views.push({ value: 'archived', label: 'Arşiv', count: groups.archived.length });
  }

  const columns = [
    {
      id: 'title',
      width: 'minmax(0,1fr)',
      header: 'Oylama',
      cell: (poll: Poll) => (
        <DataListTitle
          title={
            <Link href={pollHref(teamId, poll.id)} className="hover:underline">
              {poll.title}
            </Link>
          }
          subtitle={
            <span className={cn('text-muted-foreground block truncate', TEXT_SECONDARY)}>
              <span className="md:hidden">{shortWhen(poll.closedAt ?? poll.closesAt, now)} · </span>
              {[
                POLL_KIND_LABELS[poll.kind],
                scopeLabel(poll.scope, summary),
                votersText(poll.voters),
              ].join(' · ')}
            </span>
          }
        />
      ),
    },
    {
      id: 'closes',
      width: '10rem',
      from: 'md' as const,
      header: 'Kapanış',
      cell: (poll: Poll) => (
        <span className={cn('text-secondary-foreground', TEXT_SECONDARY)}>
          {shortWhen(poll.closedAt ?? poll.closesAt, now)}
        </span>
      ),
    },
    {
      id: 'state',
      width: '7.5rem',
      header: 'Durum',
      cell: (poll: Poll) => (
        <StatusChip {...(poll.can.vote ? votedChip(hasVoted(poll)) : pollChip(poll))} />
      ),
    },
  ];
  const emptyTitle: Record<View, string> = {
    open: 'Açık oylama yok',
    closed: 'Kapanmış oylama yok',
    archived: 'Arşiv boş',
  };

  return (
    <div className={cn('flex min-w-0 flex-col gap-4', fits && 'md:min-h-0 md:flex-1')}>
      <WorkspaceSummaryNotice workspace={workspace} />
      <CommandBar label="Oylama komutları">
        {manages && summary ? (
          <Command primary icon={Plus} label="Oylama aç" onClick={() => setAdding(true)} />
        ) : null}
        <Command icon={RefreshCw} label="Yenile" onClick={() => void load()} />
      </CommandBar>

      <ListToolbar<View>
        query={query}
        onQuery={setQuery}
        placeholder="Oylama ara"
        searchLabel="Oylama ara"
        views={views}
        view={view}
        onView={setView}
        viewsLabel="Oylamalar"
      />

      <ListBody label="Oylamalar">
        {error ? (
          <EmptyState kind="failed" title={error} onRetry={() => void load()} />
        ) : !polls ? (
          <p className={cn('text-muted-foreground', TEXT_SECONDARY)}>Yükleniyor…</p>
        ) : shown.length ? (
          <DataList
            columns={columns}
            rows={shown}
            getRowId={(poll) => poll.id}
            rowLabel={(poll) => poll.title}
          />
        ) : (
          <EmptyState
            kind={q ? 'no-results' : 'first-use'}
            title={q ? undefined : emptyTitle[view]}
            action={
              manages && summary && !q && view === 'open' ? (
                <Command icon={Vote} label="Oylama aç" onClick={() => setAdding(true)} />
              ) : undefined
            }
            onClear={() => setQuery('')}
          />
        )}
      </ListBody>

      {summary && manages ? (
        <PollDrawer
          open={adding}
          onClose={() => setAdding(false)}
          summary={summary}
          onSaved={(poll) => {
            setAdding(false);
            router.push(pollHref(teamId, poll.id));
          }}
          onFailed={() => void load()}
        />
      ) : null}
    </div>
  );
}
