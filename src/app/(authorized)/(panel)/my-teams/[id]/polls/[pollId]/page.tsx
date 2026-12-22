'use client';

import { Button, MenuItem, cn } from '@skylab-kulubu/skylcn-ui';
import {
  Archive,
  ArchiveRestore,
  CircleStop,
  ListPlus,
  Pencil,
  RefreshCw,
  Settings,
} from 'lucide-react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import { RowMenu } from '@/components/chrome/ListPage';
import { Command, CommandBar } from '@/components/chrome/object-page/CommandBar';
import { ObjectCard } from '@/components/chrome/object-page/ObjectPage';
import { EmptyState } from '@/components/chrome/PageState';
import { StatusChip } from '@/components/chrome/StatusChip';
import { useChromeCrumbName } from '@/components/layout/chrome-crumb-names';
import {
  OptionDrawer,
  OptionTaskDrawer,
  OutcomeDrawer,
  OutcomeField,
  PollDrawer,
} from '@/components/workspace/PollForms';
import { PollOptions } from '@/components/workspace/PollOptions';
import { TaskText } from '@/components/workspace/TaskText';
import {
  LeaveForTeamPage,
  WorkspaceSummaryNotice,
  useTeamWorkspace,
} from '@/components/workspace/TeamWorkspace';
import { usePoll } from '@/components/workspace/use-poll';
import { ProblemError } from '@/lib/api/core';
import { WORKSPACE_PROBLEMS, workspacesApi, type PollOption } from '@/lib/api/workspaces';
import {
  POLL_KIND_LABELS,
  POLL_PRIVACY,
  VOTES,
  answerLost,
  pollChip,
  pollHref,
  pollProblemMessage,
  votersText,
} from '@/lib/team-polls';
import { taskHref } from '@/lib/team-tasks';
import { dateLabel, scopeLabel, timeOf } from '@/lib/team-workspace';
import { useConfirm } from '@/lib/ui/use-confirm';
import { useNotify } from '@/lib/ui/use-notify';
import { useRefreshOnReturn } from '@/lib/use-refresh-on-return';
import { BUTTON_TEXT, TEXT_SECONDARY } from '@/lib/ui/type-scale';

/**
 * One poll. The people of its scope vote, and add ideas while that is open; the counts show at
 * once or only after the close. Its managers change the settings, take an option out, close it
 * with what was decided and make an option of the closed poll a draft task.
 */
export default function PollPage() {
  const params = useParams<{ pollId: string }>();
  const pollId = decodeURIComponent(params.pollId);
  const router = useRouter();
  const workspace = useTeamWorkspace();
  const teamId = workspace?.teamId ?? '';
  const summary = workspace?.summary ?? null;
  const notify = useNotify();
  const [confirm, confirmDialog] = useConfirm();
  const { poll, error, voteError, load, replace, vote } = usePoll(teamId, pollId);
  useRefreshOnReturn(() => void load());

  const [settings, setSettings] = useState(false);
  const [adding, setAdding] = useState(false);
  const [deciding, setDeciding] = useState(false);
  // Typed for a close that came too late: the decision's drawer opens with it
  const [draft, setDraft] = useState<string | null>(null);
  const [toTask, setToTask] = useState<PollOption | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const outcome = useRef('');
  const asked = useRef(0);

  useChromeCrumbName(pollHref(teamId, pollId), poll?.title);

  if (!workspace) return <LeaveForTeamPage />;
  if (!poll) {
    return error ? (
      <EmptyState kind="failed" title={error} onRetry={() => void load()} />
    ) : (
      <p className={cn('text-muted-foreground', TEXT_SECONDARY)}>Yükleniyor…</p>
    );
  }

  const archived = Boolean(poll.archivedAt);
  const open = poll.status === 'open' && !archived;
  const closed = poll.status === 'closed' && !archived;
  const manages = poll.can.manage;
  const ideas = poll.kind === 'ideas';
  const word = ideas ? 'Fikir' : 'Seçenek';

  /** A refused command, or one whose answer was lost, may mean another poll: it is read again. */
  async function tried<T>(command: Promise<T>): Promise<T> {
    try {
      return await command;
    } catch (cause) {
      void load();
      throw cause;
    }
  }

  function doneDeciding() {
    setDeciding(false);
    setDraft(null);
  }

  function close() {
    outcome.current = '';
    asked.current += 1;
    confirm({
      title: 'Oylama kapatılsın mı?',
      description: 'Oy ve yeni seçenek alınmaz, sayılar görünür. Yeniden açılmaz.',
      content: <OutcomeField key={asked.current} onChange={(text) => (outcome.current = text)} />,
      actionLabel: 'Oylamayı kapat',
      failure: (cause) => pollProblemMessage(cause, 'Kapatılamadı'),
      // The decision's drawer may open next: the focus is its own
      closesDrawer: true,
      onConfirm: async () => {
        const typed = outcome.current.trim();
        try {
          await workspacesApi.closePoll(teamId, pollId, typed);
        } catch (cause) {
          const read = await load();
          const closedSince =
            (cause instanceof ProblemError && cause.code === WORKSPACE_PROBLEMS.pollClosed) ||
            (answerLost(cause) && read?.status === 'closed');
          if (!closedSince) throw cause;
          // By its date, by somebody else, or by a close whose answer was lost
          if (typed && typed !== read?.outcome) {
            setDraft(typed);
            setDeciding(true);
            return;
          }
        }
        notify.success('Oylama kapandı');
        await load();
      },
    });
  }

  function archive() {
    confirm({
      title: 'Oylama arşivlensin mi?',
      description: 'Listeden ve İşlerim’den kalkar, oy almaz. Arşivden çıkarabilirsin.',
      actionLabel: 'Arşivle',
      failure: (cause) => pollProblemMessage(cause, 'Arşivlenemedi'),
      onConfirm: async () => {
        await tried(workspacesApi.archivePoll(teamId, pollId));
        notify.undoable(
          'Oylama arşivlendi',
          async () => {
            await tried(workspacesApi.restorePoll(teamId, pollId));
            await load();
          },
          'Oylama arşivden çıktı',
        );
        await load();
      },
    });
  }

  async function restore() {
    setActionError(null);
    try {
      await tried(workspacesApi.restorePoll(teamId, pollId));
      notify.success('Oylama arşivden çıktı');
      await load();
    } catch (cause) {
      setActionError(pollProblemMessage(cause, 'Arşivden çıkarılamadı'));
    }
  }

  function remove(option: PollOption) {
    confirm({
      title: `"${option.title}" kaldırılsın mı?`,
      description: 'Verilen oylar da silinir. Geri getirilemez.',
      actionLabel: 'Kaldır',
      failure: (cause) => pollProblemMessage(cause, 'Kaldırılamadı'),
      onConfirm: async () => {
        await tried(workspacesApi.removePollOption(teamId, pollId, option.id));
        notify.success(`${word} kaldırıldı`);
        await load();
      },
    });
  }

  const action = (option: PollOption) => {
    if (option.taskId) {
      return (
        <Link
          href={taskHref(teamId, option.taskId)}
          aria-label={`${option.title}: görevi aç`}
          className={cn('text-skylab-300 shrink-0 hover:underline', TEXT_SECONDARY)}
        >
          Görevi aç
        </Link>
      );
    }
    if (manages && open) {
      return (
        <RowMenu rowName={option.title}>
          <MenuItem destructive onClick={() => remove(option)}>
            Kaldır
          </MenuItem>
        </RowMenu>
      );
    }
    if (manages && closed) {
      return (
        <Button
          size="sm"
          variant="outline"
          className={cn(BUTTON_TEXT, 'shrink-0')}
          aria-label={`${option.title}: göreve çevir`}
          onClick={() => setToTask(option)}
        >
          Göreve çevir
        </Button>
      );
    }
    return null;
  };

  const at = poll.closedAt ?? poll.closesAt;
  const facts = [
    POLL_KIND_LABELS[poll.kind],
    scopeLabel(poll.scope, summary),
    `${poll.status === 'closed' ? 'kapandı' : 'kapanış'} ${dateLabel(at)} ${timeOf(at)}`,
    votersText(poll.voters),
  ].join(' · ');
  const weights = poll.weights;

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <WorkspaceSummaryNotice workspace={workspace} />
      <CommandBar label="Oylama komutları">
        {poll.can.addOption ? (
          <Command primary icon={ListPlus} label={`${word} ekle`} onClick={() => setAdding(true)} />
        ) : null}
        {manages && open && summary ? (
          <Command icon={Settings} label="Ayarlar" onClick={() => setSettings(true)} />
        ) : null}
        {manages && open ? (
          <Command icon={CircleStop} label="Oylamayı kapat" onClick={close} />
        ) : null}
        {manages && closed ? (
          <Command
            icon={Pencil}
            label={poll.outcome ? 'Kararı düzenle' : 'Karar yaz'}
            onClick={() => setDeciding(true)}
          />
        ) : null}
        {manages && !archived ? <Command icon={Archive} label="Arşivle" onClick={archive} /> : null}
        {manages && archived ? (
          <Command icon={ArchiveRestore} label="Arşivden çıkar" onClick={() => void restore()} />
        ) : null}
        <Command icon={RefreshCw} label="Yenile" onClick={() => void load()} />
      </CommandBar>
      {error ? <EmptyState kind="failed" title={error} onRetry={() => void load()} /> : null}
      {actionError ? (
        <p role="alert" className={cn('text-destructive', TEXT_SECONDARY)}>
          {actionError}
        </p>
      ) : null}

      <ObjectCard title={poll.title} action={<StatusChip {...pollChip(poll)} />}>
        <div className="flex flex-col gap-2">
          <p className={cn('text-secondary-foreground', TEXT_SECONDARY)}>{facts}</p>
          <TaskText text={poll.description} />
          <p className={cn('text-muted-foreground', TEXT_SECONDARY)}>{POLL_PRIVACY}</p>
        </div>
      </ObjectCard>

      {poll.outcome ? (
        <ObjectCard title="Karar">
          <TaskText text={poll.outcome} />
        </ObjectCard>
      ) : null}

      <ObjectCard title={ideas ? 'Fikirler' : 'Seçenekler'}>
        <div className="flex flex-col gap-3">
          {weights && poll.resultsVisible ? (
            <p className={cn('text-muted-foreground', TEXT_SECONDARY)}>
              Puan: {VOTES.map((v) => `${v.label} ${weights[v.key]}`).join(' · ')}
            </p>
          ) : null}
          {!poll.resultsVisible ? (
            <p className={cn('text-muted-foreground', TEXT_SECONDARY)}>
              Sayılar oylama kapanınca görünür.
            </p>
          ) : null}
          {open && !poll.can.vote ? (
            <p className={cn('text-muted-foreground', TEXT_SECONDARY)}>
              Yalnız kapsamdakiler oy verir.
            </p>
          ) : null}
          {voteError ? (
            <p role="alert" className={cn('text-destructive', TEXT_SECONDARY)}>
              {voteError}
            </p>
          ) : null}
          {poll.options.length ? (
            <PollOptions poll={poll} onVote={vote} action={action} />
          ) : (
            <EmptyState
              kind="first-use"
              title={ideas ? 'Fikir yok' : 'Seçenek yok'}
              action={
                poll.can.addOption ? (
                  <Command icon={ListPlus} label={`${word} ekle`} onClick={() => setAdding(true)} />
                ) : undefined
              }
            />
          )}
        </div>
      </ObjectCard>

      <OptionDrawer
        open={adding}
        onClose={() => setAdding(false)}
        teamId={teamId}
        poll={poll}
        onAdded={() => {
          setAdding(false);
          void load();
        }}
        onFailed={() => void load()}
      />
      {manages && summary ? (
        <PollDrawer
          open={settings}
          onClose={() => setSettings(false)}
          summary={summary}
          poll={poll}
          onSaved={(saved) => {
            replace(saved);
            setSettings(false);
          }}
          onFailed={() => void load()}
        />
      ) : null}
      {manages ? (
        <>
          <OutcomeDrawer
            open={deciding}
            onClose={doneDeciding}
            teamId={teamId}
            poll={poll}
            draft={draft}
            onSaved={(saved) => {
              replace(saved);
              doneDeciding();
            }}
            onFailed={() => void load()}
          />
          <OptionTaskDrawer
            option={toTask}
            onClose={() => setToTask(null)}
            teamId={teamId}
            pollId={pollId}
            onMade={(taskId) => {
              notify.success('Taslak görev açıldı');
              router.push(taskHref(teamId, taskId));
            }}
            onFailed={() => void load()}
          />
        </>
      ) : null}
      {confirmDialog}
    </div>
  );
}
