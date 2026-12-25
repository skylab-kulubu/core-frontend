'use client';

import { TabsNav } from '@skylab-kulubu/skylcn-ui';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { EmptyState, Forbidden } from '@/components/chrome/PageState';
import { PageSkeleton } from '@/components/chrome/PageSkeleton';
import { StateCard } from '@/components/chrome/StateCard';
import { PageHeader } from '@/components/layout/PageHeader';
import { useChromeCrumbName } from '@/components/layout/chrome-crumb-names';
import type { Flash } from '@/components/news/FlashNotice';
import { NewsEditor } from '@/components/news/NewsEditor';
import { NewsHistory } from '@/components/news/NewsHistory';
import { readNewsRows } from '@/components/news/NewsList';
import { NewsResults } from '@/components/news/NewsResults';
import { useRecordMeasures } from '@/components/news/use-news-measures';
import { useAuth } from '@/context/AuthContext';
import { ProblemError } from '@/lib/api/core';
import { newsApi, type NewsKind, type NewsView } from '@/lib/api/news';
import { useCapabilities } from '@/lib/capabilities-context';
import { useAppCan } from '@/lib/use-app-can';
import { useRefreshOnReturn } from '@/lib/use-refresh-on-return';
import {
  KIND_NEW,
  KIND_UNTITLED,
  canCreateNews,
  keepOutcomes,
  listViewsFor,
  newsBase,
  newsCapabilities,
  newsProblemMessage,
  sameWaiting,
  showsNews,
  withAnswer,
  withSites,
} from '@/lib/news-ui';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Where each of a record's tabs is, after the record's own address. */
const SECTION_PATH = { content: '', history: '/history', results: '/results' } as const;
type NewsSection = keyof typeof SECTION_PATH;

/** The record with where its e-mails stand as `read` says it: the sends, their Teams, the way back. */
function withSends(view: NewsView, read: NewsView): NewsView {
  return {
    ...view,
    emailSends: read.emailSends,
    emailTeams: { ...read.emailTeams, ...view.emailTeams },
    can: { ...view.can, withdrawEmail: read.can?.withdrawEmail },
  };
}

/**
 * A haber's or a duyuru's page: a new one (`id` left out) or core's record. An old address
 * that names the record by its slug (the announcement editor's, before core) opens it too.
 * A record has two tabs: İçerik (the editor, or the version to decide) and Geçmiş (its
 * versions, their differences and the audit record); one that was published has Sonuçlar too
 * (what came of it), once core counts something of it or for who may open its Short link.
 */
export function NewsEditorPage({
  kind,
  id,
  section = 'content',
}: {
  kind: NewsKind;
  id?: string;
  section?: NewsSection;
}) {
  const router = useRouter();
  // The router for the reads below, which must not start again when it is drawn anew
  const routerRef = useRef(router);
  routerRef.current = router;
  const { user } = useAuth();
  const capabilities = useCapabilities();
  const news = newsCapabilities(capabilities);
  const base = newsBase(kind);
  const [recordId, setRecordId] = useState<string | undefined>(id);
  const [view, setView] = useState<NewsView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [missing, setMissing] = useState(false);
  // Bumped after a transition, so the editor opens anew from what core holds
  const [round, setRound] = useState(0);
  const [flash, setFlash] = useState<Flash | null>(null);

  // core's answer is read again on return and every few minutes: a new answer must not
  // read the record again and open the editor anew over what is being typed
  const newsRef = useRef(news);
  newsRef.current = news;
  const ready = news !== null;

  const load = useCallback(async () => {
    const caps = newsRef.current;
    if (!recordId || !caps) return;
    setError(null);
    try {
      if (!UUID.test(recordId)) {
        // An old address: the slug of a record core imported, a haber's or a duyuru's
        const rows = await readNewsRows(listViewsFor(caps));
        const found = rows.find((row) => row.slug === recordId);
        if (found)
          routerRef.current.replace(`${newsBase(found.kind)}/${found.id}${SECTION_PATH[section]}`);
        else setMissing(true);
        return;
      }
      const next = await newsApi.get(recordId);
      if (next.kind !== kind) {
        routerRef.current.replace(`${newsBase(next.kind)}/${next.id}${SECTION_PATH[section]}`);
        return;
      }
      setView(next);
      setRound((value) => value + 1);
    } catch (err) {
      if (err instanceof ProblemError && err.status === 404) setMissing(true);
      else setError(newsProblemMessage(err, 'Kayıt yüklenemedi'));
    }
    // `ready` starts the first read once core answered; later answers do not read again
  }, [recordId, kind, ready, section]);

  useEffect(() => {
    void load();
  }, [load]);

  // core answers `emailSends` (and whether one may be taken back) to a read alone: a write's
  // answer keeps those last read
  const keepSends = useCallback(
    (next: NewsView) =>
      setView((held) => {
        if (!held) return next;
        const view = next.emailSends || !held.emailSends ? next : withSends(next, held);
        return keepOutcomes(view, held);
      }),
    [],
  );
  const refreshSends = useCallback(async () => {
    if (!recordId || !UUID.test(recordId)) return;
    const read = await newsApi.get(recordId);
    setView((held) => (held ? withSends(held, read) : held));
  }, [recordId]);
  // A failed read on return leaves the state last read
  useRefreshOnReturn(
    () => void refreshSends().catch(() => undefined),
    Boolean(view?.emailSends?.length),
  );

  const viewRef = useRef(view);
  viewRef.current = view;
  const say = (text?: string | null) => setFlash(text ? { text } : null);
  // The sites' answers alone, without opening the editor anew over what is being typed. Another
  // version waiting is only told (`moved`), and shown when `take` asks for it: the whole record,
  // with the editor opened anew, where `reopen` finds all that is typed in it
  const refreshSites = useCallback(
    async ({
      take = false,
      reopen,
    }: { take?: boolean; reopen?: (read: NewsView) => boolean } = {}) => {
      const held = viewRef.current;
      if (!held) return null;
      const read = await newsApi.get(held.id);
      const moved = !sameWaiting(held, read);
      if (moved && take && reopen?.(read)) {
        setView(read);
        setRound((value) => value + 1);
      } else {
        setView((now) => {
          if (!now || (moved && !take)) return now;
          return withSites(now, read, { moved });
        });
      }
      return { moved, pending: withSites(held, read, { moved }).pending };
    },
    [],
  );

  const liveId = view?.live ? view.id : null;
  const results = useRecordMeasures(liveId);
  const mayCreate = useAppCan(false)('url.create');
  const onSurfaces = view?.publication === 'live';

  const latest = view ? (view.draft ?? view.pending ?? view.live) : null;
  const title = view ? latest?.title || KIND_UNTITLED[kind] : KIND_NEW[kind];
  useChromeCrumbName(`${base}/${recordId ?? 'new'}`, view ? title : null);

  if (capabilities.status === 'loading') return <PageSkeleton variant="detail" />;
  if (capabilities.status === 'ready' && capabilities.data.news?.mode !== 'on') {
    return <StateCard title="Haber ve duyuru yazımı kapalı" />;
  }
  if (!news) return <Forbidden pageTitle={title} />;
  // A record is core's to show or not (a member's own draft stays theirs to read after the
  // Team keeps News to its Leaders again); a new one needs someone who writes
  if (!recordId && (!showsNews(news) || !canCreateNews(news))) {
    return <Forbidden pageTitle={title} />;
  }
  if (missing) return <EmptyState kind="failed" title="Kayıt bulunamadı" />;
  if (error) return <EmptyState kind="failed" title={error} onRetry={() => void load()} />;
  if (recordId && !view) return <PageSkeleton variant="detail" />;

  const hasResults =
    results.status === 'ready' ||
    results.status === 'failed' ||
    (results.status === 'none' && onSurfaces && mayCreate) ||
    (section === 'results' && results.status === 'loading');
  const tabs =
    view && recordId ? (
      <TabsNav
        aria-label={title}
        items={[
          { href: `${base}/${view.id}`, label: 'İçerik' },
          { href: `${base}/${view.id}/history`, label: 'Geçmiş' },
          ...(hasResults ? [{ href: `${base}/${view.id}/results`, label: 'Sonuçlar' }] : []),
        ]}
        activeHref={`${base}/${view.id}${SECTION_PATH[section]}`}
      />
    ) : null;

  if (section === 'history' && view) {
    return (
      <div className="space-y-4">
        <PageHeader title={title} />
        {tabs}
        <NewsHistory
          view={view}
          kind={kind}
          news={news}
          flash={flash?.text}
          onReload={(message) => {
            say(message);
            void load();
          }}
        />
      </div>
    );
  }

  if (section === 'results' && view) {
    return (
      <div className="space-y-4">
        <PageHeader title={title} />
        {tabs}
        <NewsResults
          results={results}
          newsId={liveId}
          kind={kind}
          live={onSurfaces}
          mayCreate={mayCreate}
        />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <PageHeader title={title} />
      {tabs}
      <NewsEditor
        key={`${recordId ?? 'new'}-${round}`}
        kind={kind}
        view={view}
        news={news}
        userId={user?.id}
        flash={flash}
        onCreated={(created) => {
          setView(created);
          // The record exists now: its own address, without opening the page again
          window.history.replaceState(null, '', `${base}/${created.id}`);
        }}
        onChanged={keepSends}
        onRefreshSends={refreshSends}
        onSiteAnswer={(answer) => setView((held) => (held ? withAnswer(held, answer) : held))}
        onRefreshSites={refreshSites}
        onFlash={say}
        onReload={(message) => {
          say(message);
          if (!recordId && view) setRecordId(view.id);
          else void load();
        }}
      />
    </div>
  );
}
