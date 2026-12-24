'use client';

import { DescriptionList, Notice, Skeleton } from '@skylab-kulubu/skylcn-ui';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActionButton } from '@/components/chrome/ActionButton';
import { DrawerProblem } from '@/components/chrome/DrawerProblem';
import { FieldLabel } from '@/components/chrome/FieldLabel';
import { LoadError } from '@/components/chrome/LoadError';
import { ObjectCard } from '@/components/chrome/object-page/ObjectPage';
import { SaveButton } from '@/components/chrome/SaveButton';
import { StateCard } from '@/components/chrome/StateCard';
import { StatusChip } from '@/components/chrome/StatusChip';
import { TextArea } from '@/components/chrome/TextArea';
import { ReportImages } from '@/components/problem-reports/ReportImages';
import { ProblemError } from '@/lib/api/core';
import {
  problemReportsApi,
  type ProblemReport,
  type ProblemReportChange,
} from '@/lib/api/problem-reports';
import {
  REPORT_KIND,
  REPORT_STATUS,
  reportAppName,
  reportGone,
  reportPlatform,
  reportProblem,
  reportWhen,
} from '@/lib/problem-reports';
import { TEXT_SECONDARY } from '@/lib/ui/type-scale';
import { useNotify } from '@/lib/ui/use-notify';
import { useRefreshOnReturn } from '@/lib/use-refresh-on-return';
import { CheckCircle2, RotateCcw } from 'lucide-react';

type Loaded =
  | { kind: 'loading' }
  | { kind: 'failed'; text: string }
  /** The person may no longer read it, or it was deleted: nothing of it stays on screen. */
  | { kind: 'gone' }
  | { kind: 'ready'; report: ProblemReport };

const CHANGED =
  'Bildirim bu arada değişti, yazdığın kaydedilmedi. Güncel hâline bakıp yeniden kaydet.';
/** The same when nothing typed is at stake: only its closing or opening again was refused. */
const MOVED = 'Bildirim bu arada değişti. Güncel hâline bakıp yeniden dene.';

/** Whether the report already is as `change` asks: an earlier try whose answer was lost went through. */
const holds = (report: ProblemReport, change: ProblemReportChange) =>
  (change.status === undefined || report.status === change.status) &&
  (change.answer === undefined || report.answer === change.answer);

/** One report beside the list: its text, the device, the screenshots, and the answer to it. */
export function ReportPanel({
  id,
  canManage,
  onChanged,
  onDirty,
}: {
  id: string;
  /** core's `problemReport.manage`; DK reads only. */
  canManage: boolean;
  /** What core has of the report now; null when this person can no longer read it. */
  onChanged: (id: string, report: ProblemReport | null) => void;
  /** Whether an answer is typed and not saved. */
  onDirty: (dirty: boolean) => void;
}) {
  const notify = useNotify();
  const [state, setState] = useState<Loaded>({ kind: 'loading' });
  const [draft, setDraft] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [saving, setSaving] = useState<'answer' | 'status' | null>(null);
  const report = state.kind === 'ready' ? state.report : null;
  const saved = report?.answer ?? '';
  const answer = draft.trim();
  const changed = canManage && answer !== '' && answer !== saved.trim();
  const dirty = canManage && report !== null && answer !== saved.trim();

  useEffect(() => {
    onDirty(dirty);
    return () => onDirty(false);
  }, [dirty, onDirty]);

  // Read by the callbacks below as they are now, not as they were when a request left
  const now = useRef({ report, dirty, answer });
  useEffect(() => {
    now.current = { report, dirty, answer };
  });

  const gone = useCallback(() => {
    setState({ kind: 'gone' });
    setDraft('');
    setProblem(null);
    onChanged(id, null);
  }, [id, onChanged]);

  /**
   * Shows what core has now; a typed answer core does not have stays, with a word that the report
   * moved on. Says whether one stayed.
   */
  const accept = useCallback((next: ProblemReport) => {
    const { report: shown, dirty, answer: typed } = now.current;
    const unsaved = dirty && typed !== (next.answer ?? '').trim();
    setState({ kind: 'ready', report: next });
    if (!unsaved) setDraft(next.answer ?? '');
    else if (shown && shown.updatedAt !== next.updatedAt) setProblem(CHANGED);
    return unsaved;
  }, []);

  const read = useCallback(async () => {
    try {
      const next = await problemReportsApi.get(id);
      return { next, unsaved: accept(next) };
    } catch (err) {
      if (reportGone(err)) gone();
      // What was read before stays: only a first read that failed has nothing to show
      else if (!now.current.report)
        setState({ kind: 'failed', text: reportProblem(err, 'Bildirim yüklenemedi.') });
      return null;
    }
  }, [id, accept, gone]);
  useEffect(() => {
    void read();
  }, [read]);
  const reread = useCallback(() => void read(), [read]);
  // Access can go while the report is open: coming back to the tab asks again
  useRefreshOnReturn(reread, state.kind === 'ready');

  async function save(change: ProblemReportChange, said: string) {
    if (!report || saving) return;
    setSaving(change.answer === undefined ? 'status' : 'answer');
    setProblem(null);
    try {
      const next = await problemReportsApi.update(id, report.updatedAt, change);
      setState({ kind: 'ready', report: next });
      if (change.answer !== undefined) setDraft(next.answer ?? '');
      onChanged(id, next);
      notify.success(said);
    } catch (err) {
      if (!(err instanceof ProblemError && err.code === 'problem_report_changed')) {
        setProblem(reportProblem(err, 'Kaydedilemedi. Tekrar dene.'));
        if (reportGone(err)) await read();
        return;
      }
      setProblem(change.answer === undefined ? MOVED : CHANGED);
      const fresh = await read();
      if (!fresh) return;
      onChanged(id, fresh.next);
      if (holds(fresh.next, change)) {
        setProblem(null);
        notify.success(said);
      } else if (!fresh.unsaved) {
        setProblem(MOVED);
      }
    } finally {
      setSaving(null);
    }
  }

  if (state.kind === 'loading') {
    return (
      <>
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-40 w-full" />
      </>
    );
  }
  if (state.kind === 'failed') return <LoadError title={state.text} onRetry={read} />;
  if (state.kind === 'gone' || !report) {
    return (
      <StateCard
        title="Bildirim açılamıyor"
        description="Silinmiş ya da görme yetkin kalkmış."
        tone="warning"
      />
    );
  }

  const open = report.status === 'open';
  const { context } = report;
  const facts = [
    { label: 'Bildiren', value: report.reporter ? report.reporter.displayName || '—' : 'Sen' },
    { label: 'Gönderildi', value: reportWhen(report.createdAt) },
    { label: 'Uygulama', value: `${reportAppName(report.app)} ${context.appVersion}`.trim() },
    {
      label: 'İşletim sistemi',
      value: `${reportPlatform(context.platform)} ${context.osVersion}`.trim() || '—',
    },
    { label: 'Cihaz', value: context.device || '—' },
    { label: 'Ekran', value: context.screen || '—' },
    { label: 'Dil', value: context.locale || '—' },
  ];
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <StatusChip
          kind={REPORT_STATUS[report.status].kind}
          label={REPORT_STATUS[report.status].label}
        />
        <StatusChip kind="neutral" label={REPORT_KIND[report.kind]} />
      </div>
      <ObjectCard title="Bildirim">
        <p className="text-sm break-words whitespace-pre-line">{report.description}</p>
      </ObjectCard>
      <ReportImages reportId={id} onRefused={reread} />
      <ObjectCard title="Ayrıntılar">
        <DescriptionList columns={1} items={facts} />
      </ObjectCard>
      {!canManage || (dirty && saved) ? (
        <ObjectCard title={canManage ? 'Kayıtlı yanıt' : 'Yanıt'}>
          <p className="text-sm break-words whitespace-pre-line">
            {saved || 'Henüz yanıtlanmadı.'}
          </p>
        </ObjectCard>
      ) : null}
      {canManage ? (
        <form
          className="space-y-3"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            if (!changed) return;
            // core changes a closed report's answer only while it opens it again
            void save(
              open ? { answer } : { answer, status: 'open' },
              open ? 'Yanıt kaydedildi' : 'Yanıt kaydedildi, bildirim yeniden açıldı',
            );
          }}
        >
          <label className="block space-y-1">
            <FieldLabel>Yanıt</FieldLabel>
            <TextArea rows={5} value={draft} onChange={(event) => setDraft(event.target.value)} />
          </label>
          <p className={`text-muted-foreground ${TEXT_SECONDARY}`}>
            Yanıt yalnız bildirene e-postayla gider, uygulamadaki kutusuna da haber düşer. Yanıtı
            değiştirirsen yeniden gider.
          </p>
          {problem === CHANGED || problem === MOVED ? (
            <Notice tone="warning" title={problem} role="alert" />
          ) : problem ? (
            <DrawerProblem>{problem}</DrawerProblem>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <SaveButton pending={saving === 'answer'} disabled={!changed || saving !== null}>
              {open ? 'Yanıtı kaydet' : 'Yeniden aç ve yanıtı kaydet'}
            </SaveButton>
            {open ? (
              <ActionButton
                icon={CheckCircle2}
                showLabel
                label={changed ? 'Yanıtı kaydet ve kapat' : 'Bildirimi kapat'}
                disabled={saving !== null}
                onClick={() =>
                  void save(
                    changed ? { answer, status: 'closed' } : { status: 'closed' },
                    changed ? 'Yanıt kaydedildi, bildirim kapatıldı' : 'Bildirim kapatıldı',
                  )
                }
              />
            ) : (
              <ActionButton
                icon={RotateCcw}
                showLabel
                label="Yeniden aç"
                disabled={saving !== null}
                onClick={() => void save({ status: 'open' }, 'Bildirim yeniden açıldı')}
              />
            )}
          </div>
        </form>
      ) : null}
    </>
  );
}
