'use client';

import { DescriptionList, Notice } from '@skylab-kulubu/skylcn-ui';
import { RefreshCw, RotateCcw, SearchCheck } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { ObjectCard } from '@/components/chrome/object-page/ObjectPage';
import { Command, CommandBar } from '@/components/chrome/object-page/CommandBar';
import { EmptyState, Forbidden } from '@/components/chrome/PageState';
import { PageSkeleton } from '@/components/chrome/PageSkeleton';
import { StateCard } from '@/components/chrome/StateCard';
import { PageHeader } from '@/components/layout/PageHeader';
import { readNewsList } from '@/components/news/NewsList';
import { NewsTabs } from '@/components/news/NewsTabs';
import { ProblemError } from '@/lib/api/core';
import { newsApi, type NewsConsistencyReport, type NewsSummary } from '@/lib/api/news';
import { useCapabilities } from '@/lib/capabilities-context';
import {
  DIFFERENCE_LABEL,
  KIND_UNTITLED,
  NEWS_AREA_TITLE,
  NEWS_HEALTH_HREF,
  REPORT_COUNT_LABEL,
  newsBase,
  newsCapabilities,
  newsProblemMessage,
  showsHealth,
  teamLabel,
} from '@/lib/news-ui';
import { useConfirm } from '@/lib/ui/use-confirm';
import { useNotify } from '@/lib/ui/use-notify';
import { TEXT_SECONDARY } from '@/lib/ui/type-scale';

const WHEN = new Intl.DateTimeFormat('tr-TR', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Europe/Istanbul',
});

function when(raw?: string | null): string {
  if (!raw) return '—';
  const at = new Date(raw);
  return Number.isNaN(at.getTime()) ? '—' : WHEN.format(at);
}

/** The differences core's check writes again on its own (consistency.go selfMending). */
const SELF_MENDING = new Set(['stale', 'not_written']);

/** The report's state: none run yet, no publisher configured, or the latest. */
type ReportState =
  | { kind: 'loading' }
  | { kind: 'none' }
  | { kind: 'off' }
  | { kind: 'failed'; message: string }
  | { kind: 'ok'; report: NewsConsistencyReport };

const TRIGGER: Record<string, string> = {
  nightly: 'Gece denetimi',
  manual: 'Elle başlatıldı',
};

/** What the check says the publisher stopped on or failed with, said plainly. */
function reportError(code: string): string {
  return code ? `Denetim yarıda kaldı (${code}).` : '';
}

/**
 * Yayın durumu (ticket 15, spec §9.1): the News whose publication to the sites fails (core
 * keeps trying; YK is told after an hour), and the latest consistency check of core against
 * inscribed. YK and ADMIN run the check, and write core's state over the differences;
 * DK reads.
 */
export function NewsHealth() {
  const capabilities = useCapabilities();
  const news = newsCapabilities(capabilities);
  const notify = useNotify();
  const [confirm, confirmDialog] = useConfirm();
  const [failing, setFailing] = useState<NewsSummary[] | null>(null);
  const [failingError, setFailingError] = useState<string | null>(null);
  const [report, setReport] = useState<ReportState>({ kind: 'loading' });
  const [running, setRunning] = useState(false);
  const visible = showsHealth(news);
  const readsAll = Boolean(news?.canReadAll);

  const load = useCallback(async () => {
    if (!visible) return;
    setFailing(null);
    setFailingError(null);
    setReport({ kind: 'loading' });
    const rows = readsAll
      ? readNewsList(['all'])
          .then((answer) =>
            setFailing(answer.rows.filter((row) => row.failingSince && row.state !== 'trashed')),
          )
          .catch((err: unknown) => {
            setFailing([]);
            setFailingError(newsProblemMessage(err, 'Kayıtlar yüklenemedi'));
          })
      : Promise.resolve(setFailing([]));
    const last = newsApi
      .consistencyReport()
      .then((data) => setReport({ kind: 'ok', report: data }))
      .catch((err: unknown) => {
        if (err instanceof ProblemError && err.status === 404) setReport({ kind: 'none' });
        else if (err instanceof ProblemError && err.code === 'news_publisher_off')
          setReport({ kind: 'off' });
        else setReport({ kind: 'failed', message: newsProblemMessage(err, 'Denetim okunamadı') });
      });
    await Promise.all([rows, last]);
  }, [visible, readsAll]);

  useEffect(() => {
    void load();
  }, [load]);

  if (capabilities.status === 'loading') return <PageSkeleton />;
  if (capabilities.status === 'failed') {
    return (
      <EmptyState
        kind="failed"
        title="Yayın durumu yüklenemedi"
        onRetry={() => location.reload()}
      />
    );
  }
  if (capabilities.data.news?.mode !== 'on') {
    return <StateCard title="Haber ve duyuru yazımı kapalı" />;
  }
  if (!visible) return <Forbidden pageTitle={NEWS_AREA_TITLE} />;

  const manages = Boolean(news?.canManage);

  async function run(reapply: boolean) {
    setRunning(true);
    try {
      const data = await newsApi.runConsistencyCheck(reapply);
      setReport({ kind: 'ok', report: data });
      notify.success(reapply ? 'Farklar sitelere yeniden yazılıyor' : 'Denetim bitti');
    } catch (err) {
      if (err instanceof ProblemError && err.code === 'news_publisher_off') {
        setReport({ kind: 'off' });
        return;
      }
      throw err;
    } finally {
      setRunning(false);
    }
  }

  function askRun() {
    confirm({
      title: 'Tutarlılık denetimi şimdi çalışsın mı?',
      description:
        "core'daki haber ve duyurular sitelerdeki kayıtlarla karşılaştırılır. Yalnız sayılar ve kayıt adresleri yazılır.",
      actionLabel: 'Denetimi çalıştır',
      destructive: false,
      onConfirm: () => run(false),
      failure: (err) => newsProblemMessage(err, 'Denetim çalışmadı'),
    });
  }

  function askReapply() {
    confirm({
      title: "Farklı kayıtlara core'daki hâl yazılsın mı?",
      description:
        "Denetim yeniden çalışır; sitelerde farklı bulunan her kayıt core'daki onaylı hâliyle yeniden yazılır ya da kaldırılır. core'un bilmediği kayıtlara dokunulmaz.",
      actionLabel: 'Yeniden yaz',
      onConfirm: () => run(true),
      failure: (err) => newsProblemMessage(err, 'Yeniden yazılamadı'),
    });
  }

  // What the check mends itself (core's selfMending: its own state written again) is no
  // difference for a person to look at
  const differences =
    report.kind === 'ok'
      ? report.report.differences.filter((row) => !SELF_MENDING.has(row.kind))
      : [];

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3">
        <PageHeader title={NEWS_AREA_TITLE} />
        <NewsTabs active={NEWS_HEALTH_HREF} />
        <CommandBar label="Yayın durumu komutları">
          {manages ? (
            <>
              <Command
                primary
                icon={SearchCheck}
                label="Denetimi çalıştır"
                onClick={askRun}
                disabled={running || report.kind === 'off'}
              />
              <Command
                icon={RotateCcw}
                label="Farkları yeniden yaz"
                onClick={askReapply}
                disabled={running || report.kind === 'off'}
              />
            </>
          ) : null}
          <Command icon={RefreshCw} label="Yenile" onClick={() => void load()} />
        </CommandBar>
      </div>

      <ObjectCard title="Sitelere yazılamayanlar">
        {failing === null ? (
          <p className={`text-subtle-foreground ${TEXT_SECONDARY}`}>Yükleniyor…</p>
        ) : failingError ? (
          <p role="alert" className={`text-destructive ${TEXT_SECONDARY}`}>
            {failingError}
          </p>
        ) : failing.length === 0 ? (
          <p className={`text-secondary-foreground ${TEXT_SECONDARY}`}>
            Bütün kayıtlar sitelere yazıldı.
          </p>
        ) : (
          <ul className="flex flex-col gap-2">
            {failing.map((row) => (
              <li key={row.id} className="flex flex-wrap items-baseline justify-between gap-2">
                <Link
                  href={`${newsBase(row.kind)}/${row.id}`}
                  className="text-foreground hover:text-skylab-300 text-sm font-medium"
                >
                  {row.title || KIND_UNTITLED[row.kind]}
                </Link>
                <span className={`text-subtle-foreground ${TEXT_SECONDARY}`}>
                  {teamLabel(row.ownerTeam)} · {when(row.failingSince)} tarihinden beri
                </span>
              </li>
            ))}
          </ul>
        )}
      </ObjectCard>

      <ObjectCard title="Son tutarlılık denetimi">
        {report.kind === 'loading' ? (
          <p className={`text-subtle-foreground ${TEXT_SECONDARY}`}>Yükleniyor…</p>
        ) : report.kind === 'none' ? (
          <p className={`text-secondary-foreground ${TEXT_SECONDARY}`}>
            Henüz denetim yapılmadı. Denetim her gece 04:15&apos;te kendiliğinden çalışır.
          </p>
        ) : report.kind === 'off' ? (
          <Notice tone="warning" title="Yayıncı kurulu değil">
            <p className={TEXT_SECONDARY}>core sitelere yazmıyor; karşılaştırılacak bir şey yok.</p>
          </Notice>
        ) : report.kind === 'failed' ? (
          <p role="alert" className={`text-destructive ${TEXT_SECONDARY}`}>
            {report.message}
          </p>
        ) : (
          <div className="flex flex-col gap-3">
            <DescriptionList
              columns={2}
              items={[
                {
                  label: 'Ne zaman',
                  value: `${when(report.report.finishedAt ?? report.report.startedAt)} · ${
                    TRIGGER[report.report.trigger] ?? report.report.trigger
                  }`,
                },
                ...Object.entries(REPORT_COUNT_LABEL).map(([key, label]) => ({
                  label,
                  value: String(report.report.counts[key] ?? 0),
                })),
                { label: 'Fark', value: String(differences.length) },
                ...(report.report.reapplied
                  ? [{ label: 'Yeniden yazılan', value: String(report.report.reapplied) }]
                  : []),
              ]}
            />
            {report.report.error ? (
              <Notice tone="warning" title={reportError(report.report.error)} />
            ) : null}
            {differences.length ? (
              <ul className="flex flex-col gap-1.5">
                {differences.map((row, index) => (
                  <li
                    key={`${row.kind}-${row.slug}-${index}`}
                    className="flex flex-wrap items-baseline justify-between gap-2"
                  >
                    {row.newsId ? (
                      <Link
                        href={`/news/${row.newsId}`}
                        className="text-foreground hover:text-skylab-300 text-sm"
                      >
                        {row.slug || row.newsId}
                      </Link>
                    ) : (
                      <span className="text-foreground text-sm">{row.slug}</span>
                    )}
                    <span className={`text-warning ${TEXT_SECONDARY}`}>
                      {DIFFERENCE_LABEL[row.kind] ?? row.kind}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className={`text-secondary-foreground ${TEXT_SECONDARY}`}>
                core ile siteler aynı.
              </p>
            )}
          </div>
        )}
      </ObjectCard>
      {confirmDialog}
    </div>
  );
}
