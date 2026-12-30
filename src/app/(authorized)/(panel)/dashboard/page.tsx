'use client';

import { Button, Notice, Skeleton } from '@skylab-kulubu/skylcn-ui';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { PageSkeleton } from '@/components/chrome/PageSkeleton';
import { EmptyState } from '@/components/chrome/PageState';
import { TodoCard, TodoLine, WeekCard } from '@/components/dashboard/HomeSections';
import { ModuleHealthLine } from '@/components/dashboard/ModuleHealthLine';
import { NoPanelAccess } from '@/components/layout/NoPanelAccess';
import { PageHeader } from '@/components/layout/PageHeader';
import { useChromeNavigation } from '@/components/layout/use-navigation-context';
import { useAuth } from '@/context/AuthContext';
import { dashboardApi, type DashboardSummary } from '@/lib/api/dashboard';
import { newsApi, type NewsListView, type NewsSummary } from '@/lib/api/news';
import { canSeeSchedulingNav, isAdmin, isPrivileged } from '@/lib/auth/groups';
import { coreProblemMessage } from '@/lib/core-problems';
import { homeView } from '@/lib/dashboard/home';
import { panelHome, panelHomeBeforeAnswers } from '@/lib/navigation/sidebar-nav';
import { useCapabilities } from '@/lib/capabilities-context';
import {
  asksSiteTodo,
  newsCapabilities,
  newsTodoRows,
  siteTodoRow,
  todoViewsFor,
  type NewsTodoRow,
} from '@/lib/news-ui';
import { BUTTON_TEXT } from '@/lib/ui/type-scale';

// The charts and their library load on their own, after the strip
const HomeCharts = dynamic(() => import('@/components/dashboard/HomeCharts'), {
  ssr: false,
  loading: () => <ChartsSkeleton />,
});

function ChartsSkeleton() {
  return (
    <div className="flex flex-col gap-6" aria-hidden>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-28 rounded-xl" />
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <Skeleton className="h-72 rounded-xl lg:col-span-2" />
        <Skeleton className="h-72 rounded-xl" />
      </div>
    </div>
  );
}

type SummaryState =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'ok'; summary: DashboardSummary };

/** Where the panel opens: still deciding, a page, no page at all, or unknown (a failed read). */
type Home =
  | { kind: 'wait' }
  | { kind: 'page'; href: string }
  | { kind: 'none' }
  | { kind: 'failed' };

/**
 * Where the panel opens for the signed-in person: the first page of their menu (Özet when
 * it has one; a member with short links alone goes to Kısa link, door staff to Kapı). The
 * groups and roles settle it at once for most people; anyone else waits for core and the
 * door list. With nothing to offer the person is told so, unless a read failed: then the
 * menu may only be missing, and the page offers to try again.
 */
function useHome(): Home {
  const { user } = useAuth();
  const navigation = useChromeNavigation();
  if (!user) return { kind: 'page', href: '/dashboard' };
  const known = panelHomeBeforeAnswers(user);
  if (known) return { kind: 'page', href: known };
  if (!navigation.settled) return { kind: 'wait' };
  const href = panelHome(user, navigation);
  if (href) return { kind: 'page', href };
  return navigation.failed ? { kind: 'failed' } : { kind: 'none' };
}

/**
 * The News decisions waiting on the person (YK's approvals, a Leader's reviews and what their
 * Team's site is asked), for the strip: one read of each queue core gives them; none while the
 * workflow is off or the read fails (the queue page says it then).
 */
function useNewsTodo(enabled: boolean): NewsTodoRow[] {
  const news = newsCapabilities(useCapabilities());
  const views = todoViewsFor(news).join(',');
  const asksSite = asksSiteTodo(news);
  const [rows, setRows] = useState<NewsTodoRow[]>([]);
  useEffect(() => {
    if (!enabled || (!views && !asksSite)) {
      setRows([]);
      return;
    }
    let cancelled = false;
    // Each queue page by page (100 a page, at most five): the count is the whole queue's
    const read = async (view: NewsListView) => {
      const rows: NewsSummary[] = [];
      let cursor: string | undefined;
      for (let page = 0; page < 5; page += 1) {
        const answer = await newsApi.list({ view, limit: 100, cursor });
        rows.push(...(answer.items ?? []));
        if (!answer.nextCursor) break;
        cursor = answer.nextCursor;
      }
      return rows;
    };
    // A failed read of one leaves the other's line
    const site = asksSite
      ? newsApi.siteRequests().then(
          (answer) => siteTodoRow(answer.items ?? [], new Date()),
          () => null,
        )
      : Promise.resolve(null);
    const queues = views ? views.split(',').map((view) => read(view as NewsListView)) : [];
    Promise.all([Promise.all(queues), site])
      .then(([lists, siteRow]) => {
        if (cancelled) return;
        const byId = new Map<string, NewsSummary>();
        for (const list of lists) for (const row of list) byId.set(row.id, row);
        const rows = newsTodoRows([...byId.values()], new Date());
        setRows(siteRow ? [...rows, siteRow] : rows);
      })
      .catch(() => {
        if (!cancelled) setRows([]);
      });
    return () => {
      cancelled = true;
    };
  }, [enabled, views, asksSite]);
  return rows;
}

/**
 * The home page: a thin strip of what waits on the reader and the week, then
 * the graphic summary. One request to core (GET /v1/dashboard/summary), scoped
 * by core to the reader's role and teams. Whom the menu offers no Özet lands on
 * their own first page, and someone the panel gives nothing is told so.
 */
export default function DashboardPage() {
  const { user } = useAuth();
  const router = useRouter();
  const [state, setState] = useState<SummaryState>({ kind: 'loading' });
  const [summaryTry, setTry] = useState(0);
  const home = useHome();
  const ownHome = home.kind === 'page' && home.href === '/dashboard';
  const elsewhere = home.kind === 'page' && !ownHome ? home.href : null;

  useEffect(() => {
    if (elsewhere) router.replace(elsewhere);
  }, [elsewhere, router]);
  // The server's clock is not the reader's, so dates wait for the browser
  const [now, setNow] = useState<Date | null>(null);

  useEffect(() => {
    if (!ownHome) return;
    let cancelled = false;
    setNow(new Date());
    dashboardApi
      .summary()
      .then((summary) => {
        if (!cancelled) setState({ kind: 'ok', summary });
      })
      .catch((err: unknown) => {
        if (!cancelled)
          setState({ kind: 'error', message: coreProblemMessage(err, 'Özet yüklenemedi') });
      });
    return () => {
      cancelled = true;
    };
  }, [ownHome, user?.id, summaryTry]);

  const groups = user?.groups;
  const view = useMemo(
    () => (state.kind === 'ok' && now ? homeView(state.summary, groups ?? [], now) : null),
    [state, groups, now],
  );
  const loading = state.kind === 'loading' || !now;
  const newsTodo = useNewsTodo(ownHome);
  // The News decisions first: they drop after seven days without one
  const todo =
    view?.todo || newsTodo.length ? [...newsTodo, ...(view?.todo ?? [])] : (view?.todo ?? null);
  // Nothing waiting: one line, and the week takes the row
  const todoCard = loading ? Boolean(groups && isPrivileged(groups)) : Boolean(todo?.length);

  if (home.kind === 'none') return <NoPanelAccess user={user} />;
  if (home.kind === 'failed') {
    return (
      <EmptyState kind="failed" title="Yüklenemedi" onRetry={() => window.location.reload()} />
    );
  }
  if (!ownHome) return <PageSkeleton />;

  return (
    <div className="mx-auto flex w-full max-w-7xl min-w-0 flex-col gap-6">
      <PageHeader
        title="Özet"
        meta={
          now ? (
            <span className="text-muted-foreground text-sm">
              {now.toLocaleDateString('tr-TR', {
                weekday: 'long',
                day: 'numeric',
                month: 'long',
                timeZone: 'Europe/Istanbul',
              })}
            </span>
          ) : null
        }
      />

      {state.kind === 'error' ? (
        <Notice
          tone="danger"
          title="Özet yüklenemedi"
          action={
            <Button
              className={BUTTON_TEXT}
              size="sm"
              onClick={() => {
                setState({ kind: 'loading' });
                setTry((n) => n + 1);
              }}
            >
              Yeniden dene
            </Button>
          }
        >
          {state.message}
        </Notice>
      ) : (
        <div className="flex min-w-0 flex-col gap-4">
          {!loading && todo && todo.length === 0 ? <TodoLine /> : null}
          <div className={`grid min-w-0 gap-4 ${todoCard ? 'lg:grid-cols-2' : ''}`}>
            {todoCard ? <TodoCard rows={todo ?? []} loading={loading} /> : null}
            <WeekCard
              days={view?.week ?? []}
              loading={loading}
              linked={canSeeSchedulingNav(groups ?? [])}
            />
          </div>
        </div>
      )}

      {user && isAdmin(user.groups ?? []) ? <ModuleHealthLine userId={user.id} /> : null}

      {state.kind === 'ok' && view && now ? (
        <HomeCharts
          summary={state.summary}
          home={view.home}
          privileged={isPrivileged(groups ?? [])}
          now={now}
        />
      ) : state.kind === 'loading' ? (
        <ChartsSkeleton />
      ) : null}
    </div>
  );
}
