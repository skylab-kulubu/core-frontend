'use client';

import { Button, MenuItem, MenuLinkItem, cn } from '@skylab-kulubu/skylcn-ui';
import { useCallback, useEffect, useRef, useState } from 'react';
import { FieldLabel } from '@/components/chrome/FieldLabel';
import { RowMenu } from '@/components/chrome/ListPage';
import { ObjectCard } from '@/components/chrome/object-page/ObjectPage';
import { Select } from '@/components/chrome/Select';
import { FormDrawer, LongField, useSendOnce } from '@/components/workspace/FormDrawer';
import { ScopePicker, initialScope } from '@/components/workspace/MeetingForms';
import { NoticeItem } from '@/components/workspace/NoticeItem';
import type { TeamWorkspaceValue } from '@/components/workspace/TeamWorkspace';
import { ProblemError } from '@/lib/api/core';
import { noticesApi, type TeamNotice } from '@/lib/api/workspace-notices';
import type { WorkspaceSummary } from '@/lib/api/workspaces';
import { useCapabilities } from '@/lib/capabilities-context';
import {
  KEEP_PIN,
  NOTICE_MAX,
  PIN_DAYS,
  mailsTeam,
  noticeBody,
  noticeForm,
  noticeLength,
  noticeName,
  noticeProblemMessage,
  noticesShown,
  readsNoticeArchive,
  sameNotice,
  teamMailHref,
  type NoticeForm,
} from '@/lib/team-notices';
import { scopeLabel, shortWhen } from '@/lib/team-workspace';
import { BUTTON_TEXT, TEXT_SECONDARY } from '@/lib/ui/type-scale';
import { useConfirm } from '@/lib/ui/use-confirm';
import { useNotify } from '@/lib/ui/use-notify';
import { useRefreshOnReturn } from '@/lib/use-refresh-on-return';

type Held = { rows: TeamNotice[]; archived: boolean; at: Date };

const TEXT_BUTTON = cn(
  'text-skylab-300 hover:text-foreground focus-visible:ring-ring rounded-sm outline-hidden focus-visible:ring-2',
  TEXT_SECONDARY,
);

/**
 * The Team's notices, over its overview: the pinned ones first. Who may write, change and archive
 * one is core's word (`can`). Without notices in core (404, `features.teamNotices` off) nothing.
 */
export function TeamNotices({ workspace }: { workspace: TeamWorkspaceValue }) {
  const { teamId, summary } = workspace;
  const role = summary?.role ?? workspace.team.role;
  const capabilities = useCapabilities();
  const [held, setHeld] = useState<Held | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [missing, setMissing] = useState(false);
  const [archive, setArchive] = useState(false);
  const [all, setAll] = useState(false);
  const [form, setForm] = useState<{ open: boolean; notice: TeamNotice | null }>({
    open: false,
    notice: null,
  });
  const [actionError, setActionError] = useState<string | null>(null);
  const [confirm, confirmDialog] = useConfirm();
  const notify = useNotify();
  const round = useRef(0);
  // Notlar or Arşiv as it is now: a write (and its Geri al) may end after the reader changed it
  const latest = useRef<() => Promise<void>>(async () => {});

  const offered =
    capabilities.status === 'failed' ||
    (capabilities.status === 'ready' && capabilities.data.features?.teamNotices === true);

  const load = useCallback(async () => {
    const mine = ++round.current;
    setError(null);
    try {
      const rows = await noticesApi.list(teamId, archive);
      if (mine !== round.current) return;
      setMissing(false);
      setHeld({ rows, archived: archive, at: new Date() });
    } catch (cause) {
      if (mine !== round.current) return;
      if (cause instanceof ProblemError && (cause.status === 404 || cause.status === 403)) {
        setMissing(true);
      } else setError(noticeProblemMessage(cause, 'Notlar yüklenemedi'));
    }
  }, [teamId, archive]);
  useEffect(() => {
    latest.current = load;
  }, [load]);

  useEffect(() => {
    if (offered) void load();
  }, [offered, load]);
  useRefreshOnReturn(() => {
    if (offered) void load();
  });

  if (!offered || missing) return null;
  // Not known whether core has them: nothing until it answers
  if (capabilities.status === 'failed' && !held) return null;

  const canAdd = summary?.can.manageSome === true;
  const archives = readsNoticeArchive(summary, role);
  // The answer for the other list is not shown under this one's name
  const rows = held && held.archived === archive ? held.rows : null;
  const now = held?.at ?? new Date();
  if (rows && !rows.length && !canAdd && !archives) return null;

  const shown = rows && !all ? noticesShown(rows) : (rows ?? []);
  const mails = mailsTeam(role);

  async function setArchived(notice: TeamNotice, value: boolean) {
    try {
      if (value) await noticesApi.archive(teamId, notice.id);
      else await noticesApi.update(teamId, notice.id, { archived: false });
    } finally {
      await latest.current();
    }
  }

  function askArchive(notice: TeamNotice) {
    setActionError(null);
    confirm({
      title: 'Not arşivlensin mi?',
      description: 'Listeden kalkar. Arşivden çıkarabilirsin.',
      actionLabel: 'Arşivle',
      failure: (cause) => noticeProblemMessage(cause, 'Arşivlenemedi'),
      onConfirm: async () => {
        await setArchived(notice, true);
        notify.undoable('Not arşivlendi', () => setArchived(notice, false), 'Not arşivden çıktı');
      },
    });
  }

  async function restore(notice: TeamNotice) {
    setActionError(null);
    try {
      await setArchived(notice, false);
      notify.success('Not arşivden çıktı');
    } catch (cause) {
      setActionError(noticeProblemMessage(cause, 'Arşivden çıkarılamadı'));
    }
  }

  return (
    <ObjectCard
      title={archive ? 'Arşivdeki notlar' : 'Notlar'}
      action={
        // Once read: what is there already tells whether a note whose answer was lost went in
        canAdd && !archive && rows ? (
          <Button
            size="sm"
            variant="outline"
            className={BUTTON_TEXT}
            onClick={() => setForm({ open: true, notice: null })}
          >
            Not ekle
          </Button>
        ) : undefined
      }
    >
      {actionError ? (
        <p role="alert" className={cn('text-destructive', TEXT_SECONDARY)}>
          {actionError}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className={cn('text-destructive', TEXT_SECONDARY)}>
          {error}{' '}
          <button type="button" className="underline" onClick={() => void load()}>
            Tekrar dene
          </button>
        </p>
      ) : !rows ? (
        <p role="status" className={cn('text-subtle-foreground', TEXT_SECONDARY)}>
          Yükleniyor…
        </p>
      ) : !rows.length ? (
        <p className={cn('text-subtle-foreground', TEXT_SECONDARY)}>
          {archive ? 'Arşiv boş' : 'Not yok'}
        </p>
      ) : null}
      {shown.length ? (
        <ul
          aria-label={archive ? 'Arşivdeki notlar' : 'Notlar'}
          className="divide-border-subtle flex min-w-0 flex-col divide-y"
        >
          {shown.map((notice) => (
            <NoticeItem
              key={notice.id}
              notice={notice}
              now={now}
              place={
                notice.scope.some((id) => id !== teamId) ? (
                  <span>{scopeLabel(notice.scope, summary)} ·</span>
                ) : null
              }
              menu={
                notice.can.edit ? (
                  <RowMenu rowName={noticeName(notice.body)}>
                    {notice.archivedAt ? (
                      <MenuItem onClick={() => void restore(notice)}>Arşivden çıkar</MenuItem>
                    ) : (
                      <>
                        {summary ? (
                          <MenuItem onClick={() => setForm({ open: true, notice })}>
                            Düzenle
                          </MenuItem>
                        ) : null}
                        {mails ? (
                          <MenuLinkItem
                            href={teamMailHref()}
                            target="_blank"
                            rel="noreferrer noopener"
                          >
                            E-postayla da gönder
                          </MenuLinkItem>
                        ) : null}
                        <MenuItem onClick={() => askArchive(notice)}>Arşivle</MenuItem>
                      </>
                    )}
                  </RowMenu>
                ) : null
              }
            />
          ))}
        </ul>
      ) : null}
      {(rows && noticesShown(rows).length < rows.length) || archives ? (
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          {rows && noticesShown(rows).length < rows.length ? (
            <button
              type="button"
              aria-expanded={all}
              className={TEXT_BUTTON}
              onClick={() => setAll((value) => !value)}
            >
              {all ? 'Daha az göster' : `Hepsini göster (${rows.length})`}
            </button>
          ) : null}
          {archives ? (
            <button
              type="button"
              className={TEXT_BUTTON}
              onClick={() => {
                setArchive((value) => !value);
                setAll(false);
                setActionError(null);
              }}
            >
              {archive ? 'Notlara dön' : 'Arşiv'}
            </button>
          ) : null}
        </div>
      ) : null}
      {canAdd && summary ? (
        <NoticeDrawer
          open={form.open}
          notice={form.notice}
          summary={summary}
          known={(rows ?? []).map((row) => row.id)}
          onClose={() => setForm((value) => ({ ...value, open: false }))}
          onSaved={(added) => {
            setForm((value) => ({ ...value, open: false }));
            if (!added) notify.success('Not kaydedildi');
            else if (mails) {
              notify.withAction('Not eklendi', 'E-postayla da gönder', () =>
                window.open(teamMailHref(), '_blank', 'noopener,noreferrer'),
              );
            } else notify.success('Not eklendi');
            void latest.current();
          }}
          onFailed={() => void latest.current()}
        />
      ) : null}
      {confirmDialog}
    </ObjectCard>
  );
}

function NoticeDrawer({
  open,
  notice,
  summary,
  known,
  onClose,
  onSaved,
  onFailed,
}: {
  open: boolean;
  /** null for a new one. */
  notice: TeamNotice | null;
  summary: WorkspaceSummary;
  known: readonly string[];
  onClose: () => void;
  onSaved: (added: boolean) => void;
  onFailed: () => void;
}) {
  const teamId = summary.team.id;
  const sendOnce = useSendOnce<NoticeForm, TeamNotice>();
  return (
    <FormDrawer
      open={open}
      onClose={onClose}
      title={notice ? 'Notu düzenle' : 'Not ekle'}
      action={notice ? 'Kaydet' : 'Ekle'}
      failure={notice ? 'Kaydedilemedi' : 'Eklenemedi'}
      problem={noticeProblemMessage}
      blocked={(form) => noticeLength(form.body) > NOTICE_MAX}
      initial={() => noticeForm(notice, initialScope(summary, notice?.scope))}
      onSend={async (form, start) => {
        if (!summary.can.manage && !form.scope.length) return 'Kimler için olduğunu seç.';
        const result = noticeBody(form, notice ? start : null, new Date());
        if ('error' in result) return result.error;
        const { body } = result;
        if (!notice) {
          await sendOnce(form, {
            known,
            send: () => noticesApi.create(teamId, body),
            find: async (before) =>
              (await noticesApi.list(teamId)).find(
                (row) => !before.includes(row.id) && sameNotice(form, row, teamId),
              ) ?? null,
          });
          onSaved(true);
        } else if (Object.keys(body).length) {
          await noticesApi.update(teamId, notice.id, body);
          onSaved(false);
        } else onClose();
      }}
      onFailed={onFailed}
    >
      {(form, setForm) => (
        <>
          <LongField
            label="Not"
            rows={6}
            hint="Sağlık bilgisi yazma."
            count={{ used: noticeLength(form.body), max: NOTICE_MAX }}
            value={form.body}
            onChange={(body) => setForm({ ...form, body })}
          />
          <label className="block space-y-1">
            <FieldLabel>Üstte sabitle</FieldLabel>
            <Select
              value={form.pin}
              onChange={(event) => setForm({ ...form, pin: event.target.value })}
            >
              <option value="">Hayır</option>
              {notice?.pinned && notice.pinnedUntil ? (
                <option value={KEEP_PIN}>
                  {shortWhen(notice.pinnedUntil, new Date())} tarihine kadar
                </option>
              ) : null}
              {PIN_DAYS.map(({ days, label }) => (
                <option key={days} value={String(days)}>
                  {label}
                </option>
              ))}
            </Select>
          </label>
          {summary.subTeams.some((team) => team.canManage) ? (
            <ScopePicker
              summary={summary}
              value={form.scope}
              onChange={(scope) => setForm({ ...form, scope })}
            />
          ) : null}
        </>
      )}
    </FormDrawer>
  );
}
