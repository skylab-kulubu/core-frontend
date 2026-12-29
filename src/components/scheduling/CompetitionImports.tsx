'use client';

import { Badge, Button, MenuItem, cn } from '@skylab-kulubu/skylcn-ui';
import { Download, FileUp } from 'lucide-react';
import { useCallback, useRef, useState, type ReactNode } from 'react';
import { Command } from '@/components/chrome/object-page/CommandBar';
import { ObjectCard } from '@/components/chrome/object-page/ObjectPage';
import { ReadFailure, useReadOf } from '@/components/scheduling/CompetitionAdjustments';
import { ImportReason, ResultImportDrawer } from '@/components/scheduling/CompetitionImportDrawer';
import { REASON_REQUIRED } from '@/components/scheduling/CompetitionScoring';
import { importsApi, type ResultImport } from '@/lib/api/competition-imports';
import { asksQuestions, type Stage } from '@/lib/api/competition-questions';
import {
  competitionsApi,
  forgetReads,
  type Competition,
  type CompetitionEvent,
} from '@/lib/api/competitions';
import { when } from '@/lib/competition-scoring';
import { coreProblemMessage } from '@/lib/core-problems';
import { FORMAT_LABELS, count, importedRows, revertProblem } from '@/lib/result-import';
import type { ConfirmRequest } from '@/lib/ui/use-confirm';
import { useNotify } from '@/lib/ui/use-notify';
import { BUTTON_TEXT, TEXT_SECONDARY } from '@/lib/ui/type-scale';

/**
 * Results from a file and the ranking as one, for a competition's page: the commands that go into
 * its menu (`items`) or, for who has none, onto its strip (`commands`), the past imports and the
 * drawer. Nothing over a core that imports nothing.
 */
export function useCompetitionImports({
  competition,
  stage,
  stageId,
  turn,
  editable,
  canReadTickets,
  confirm,
  onStage,
  onChanged,
  onFailure,
}: {
  competition: Competition | null;
  /** The Stage on screen: the file goes into it. */
  stage: Stage | null;
  /** Its id where there are several: only its own imports and ranking. */
  stageId?: string;
  /** The ranking on the page: the imports are read again with it. */
  turn: unknown;
  /** The reader writes its scores. */
  editable: boolean;
  /** The reader may read the event's tickets, so the e-mails too. */
  canReadTickets: boolean;
  confirm: (request: ConfirmRequest) => void;
  onStage: (next: Competition) => void;
  onChanged: () => Promise<unknown>;
  /** Something that has no place of its own failed: said on the page. */
  onFailure: (of: Competition, message: string) => void;
}): { items: ReactNode[]; commands: ReactNode; card: ReactNode; drawer: ReactNode } {
  const notify = useNotify();
  const id = competition?.id;
  const [openOf, setOpenOf] = useState<string | null>(null);
  const [saving, setSaving] = useState<'plain' | 'emails' | null>(null);
  const downloading = useRef(false);
  const reason = useRef('');

  const loadImports = useCallback(async () => ({ list: await importsApi.list(id ?? '') }), [id]);
  const imports = useReadOf<{ list: ResultImport[] | null }>(
    id,
    loadImports,
    Boolean(competition?.can) && Boolean(turn),
    turn,
  );
  const list = imports.found?.list?.filter((row) => !stageId || row.stageId === stageId) ?? null;
  // Who did it is in the history alone
  const loadHistory = useCallback(() => competitionsApi.history(id ?? ''), [id]);
  const history = useReadOf<CompetitionEvent[]>(
    id,
    loadHistory,
    Boolean(list?.length),
    imports.found,
  );

  if (!competition || (!list && !imports.error))
    return { items: [], commands: null, card: null, drawer: null };

  const known = list !== null;
  const takesFile = known && editable && (stage?.strategy === 'manual' || asksQuestions(stage));

  async function download(of: Competition, withEmail: boolean) {
    if (downloading.current) return;
    downloading.current = true;
    setSaving(withEmail ? 'emails' : 'plain');
    try {
      await importsApi.leaderboard(of.id, withEmail, ...(stageId ? [stageId] : []));
      if (withEmail) {
        // The history has a line for it now
        forgetReads(of);
        void onChanged();
      }
    } catch (err) {
      onFailure(of, coreProblemMessage(err, 'Sıralama indirilemedi'));
    } finally {
      downloading.current = false;
      setSaving(null);
    }
  }

  function askRevert(of: Competition, row: ResultImport) {
    reason.current = '';
    confirm({
      title: `${FORMAT_LABELS[row.format] ?? row.format} aktarması geri alınsın mı?`,
      description: `Bugün geçerli ${count(row.live)} satırı geri alınır; hepsi puan geçmişinde nedeniyle kalır. Elle düzeltilmiş ya da geri getirilmiş puanlar ve ilan edilmiş sonuç değişmez.`,
      content: (
        <ImportReason
          onChange={(typed) => {
            reason.current = typed;
          }}
        />
      ),
      actionLabel: 'Aktarmayı geri al',
      focusAfter: () => imports.place.current,
      failure: (err) =>
        err instanceof Error && err.message === REASON_REQUIRED
          ? REASON_REQUIRED
          : revertProblem(err),
      onConfirm: async () => {
        const why = reason.current.trim();
        if (!why) throw new Error(REASON_REQUIRED);
        try {
          await importsApi.revert(of.id, row.id, why);
        } finally {
          await Promise.all([onChanged(), imports.read()]);
        }
        notify.success('Aktarma geri alındı');
      },
    });
  }

  const downloads = [
    { key: 'csv', label: 'CSV indir', withEmail: false },
    ...(canReadTickets
      ? [{ key: 'csv-emails', label: 'E-postalarla indir', withEmail: true }]
      : []),
  ];
  const events = history.found ?? [];
  const actorOf = (kind: string, row: ResultImport) =>
    events.find((one) => one.kind === kind && one.data.importId === row.id)?.actorName;

  return {
    items: known
      ? [
          ...(takesFile
            ? [
                <MenuItem key="results" icon={FileUp} onClick={() => setOpenOf(competition.id)}>
                  Dış sonuç içe aktar…
                </MenuItem>,
              ]
            : []),
          ...downloads.map(({ key, label, withEmail }) => (
            <MenuItem
              key={key}
              icon={Download}
              onClick={() => void download(competition, withEmail)}
            >
              {label}
            </MenuItem>
          )),
        ]
      : [],
    commands: known
      ? downloads.map(({ key, label, withEmail }) => (
          <Command
            key={key}
            icon={Download}
            label={label}
            busy={saving === (withEmail ? 'emails' : 'plain')}
            onClick={() => void download(competition, withEmail)}
          />
        ))
      : null,
    card:
      imports.error || list?.length ? (
        <div ref={imports.place} tabIndex={-1} className="outline-hidden">
          <ObjectCard title="İçe aktarılan sonuçlar">
            {imports.error ? (
              <ReadFailure
                message={coreProblemMessage(imports.error, 'İçe aktarmalar yüklenemedi')}
                onRetry={imports.retry}
              />
            ) : null}
            {list?.length ? (
              <ul className="divide-border-subtle divide-y">
                {list.map((row) => (
                  <PastImport
                    key={row.id}
                    row={row}
                    by={actorOf('results_imported', row)}
                    revertedBy={actorOf('import_reverted', row)}
                    onRevert={editable ? () => askRevert(competition, row) : undefined}
                  />
                ))}
              </ul>
            ) : null}
          </ObjectCard>
        </div>
      ) : null,
    drawer:
      takesFile && stage ? (
        <ResultImportDrawer
          key={`dis-sonuc-${stage.id}`}
          competition={competition}
          stage={stage}
          open={openOf === competition.id}
          onClose={() => setOpenOf(null)}
          onStage={onStage}
          onChanged={() => Promise.all([onChanged(), imports.read()])}
          onLateFailure={(message) => onFailure(competition, message)}
        />
      ) : null,
  };
}

function PastImport({
  row,
  by,
  revertedBy,
  onRevert,
}: {
  row: ResultImport;
  by?: string;
  revertedBy?: string;
  onRevert?: () => void;
}) {
  const format = FORMAT_LABELS[row.format] ?? row.format;
  const at = when(row.recordedAt);
  return (
    <li className="flex items-center gap-3 py-2 text-sm">
      <div className="min-w-0 flex-1 break-words">
        <p className="text-foreground flex flex-wrap items-center gap-2">
          {format}
          {row.revertedAt ? <Badge tone="neutral">Geri alındı</Badge> : null}
        </p>
        <p className={cn('text-secondary-foreground', TEXT_SECONDARY)}>{importedRows(row)}</p>
        <p className={cn('text-subtle-foreground', TEXT_SECONDARY)}>
          {[by, at].filter(Boolean).join(' · ')}
        </p>
        {row.revertedAt ? (
          <p className={cn('text-subtle-foreground', TEXT_SECONDARY)}>
            Geri alındı: {[revertedBy, when(row.revertedAt)].filter(Boolean).join(' · ')}
            {row.revertReason ? <span className="block">Neden: {row.revertReason}</span> : null}
          </p>
        ) : null}
      </div>
      {onRevert && !row.revertedAt ? (
        <Button
          className={cn('shrink-0', BUTTON_TEXT)}
          size="sm"
          variant="outline"
          aria-label={`${format}, ${at}: geri al`}
          onClick={onRevert}
        >
          Geri al
        </Button>
      ) : null}
    </li>
  );
}
