'use client';

import { Notice, useToast } from '@skylab-kulubu/skylcn-ui';
import { CalendarPlus, Lock, RefreshCw, Save, Undo2, UserMinus } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ReviewItems, type ReviewItemsState } from '@/components/access-reviews/ReviewItems';
import { ReviewTargets, type ReviewFrame } from '@/components/access-reviews/ReviewTargets';
import { StartReviewDrawer } from '@/components/access-reviews/StartReviewDrawer';
import { ListPage, SummaryStrip } from '@/components/chrome/ListPage';
import { Command, CommandBar } from '@/components/chrome/object-page/CommandBar';
import { EmptyState, Forbidden } from '@/components/chrome/PageState';
import { Select } from '@/components/chrome/Select';
import { StateCard } from '@/components/chrome/StateCard';
import { StatusChip } from '@/components/chrome/StatusChip';
import { useAuth } from '@/context/AuthContext';
import {
  ACCESS_REVIEWS_HREF,
  accessReviewsOff,
  itemName,
  notCarriedOut,
  outcomeText,
  refusedItems,
  reviewedName,
  reviewPeriod,
  reviewProblem,
  reviewProgress,
  reviewStatus,
  reviewTimeLeft,
  sortItems,
  targetFilter,
  targetKey,
  targetName,
  targetNames,
} from '@/lib/access-reviews';
import {
  accessReviewsApi,
  DECISIONS_AT_ONCE,
  type AccessReview,
  type ReviewDecision,
  type ReviewItem,
  type ReviewTarget,
} from '@/lib/api/access-reviews';
import { ProblemError } from '@/lib/api/core';
import { managementMembershipsApi } from '@/lib/api/management-memberships';
import { ASKED_AT_ONCE, askEach, nameList, refusedByReason } from '@/lib/ask-each';
import { useCapabilities, useCorrectPendingReviewItems } from '@/lib/capabilities-context';
import { endLabel, istanbulDay, showsManagementTerms } from '@/lib/management-terms';
import { daysLeft, todayInTurkey } from '@/lib/subject-requests';
import { TEXT_SECONDARY } from '@/lib/ui/type-scale';
import { useConfirm } from '@/lib/ui/use-confirm';
import { useListParams } from '@/lib/ui/use-list-params';
import { useNotify } from '@/lib/ui/use-notify';
import { useUnsavedChanges } from '@/lib/ui/use-unsaved-changes';

const TITLE = 'Erişim gözden geçirme';

/** core deletes the items this many days after the close. */
const ITEMS_KEPT_DAYS = 30;

type Drafts = ReadonlyMap<string, { item: ReviewItem; decision: ReviewDecision }>;
const NO_DRAFTS: Drafts = new Map();

/** Vazgeç asks before it drops this many marks. */
const ASKS_TO_DROP = 10;

type ReviewsState =
  | { status: 'loading' }
  | { status: 'off' }
  | { status: 'forbidden' }
  | { status: 'failed'; message: string }
  | { status: 'ready'; reviews: AccessReview[] };

/** Some of the reader's own removals were not carried out; the message says whose and why. */
class RemovalsLeft extends Error {
  constructor(
    message: string,
    /** core did not come to some of them: asking again may help. */
    readonly again: boolean,
  ) {
    super(message);
  }
}

function chunks<T>(rows: readonly T[], size: number): T[][] {
  return Array.from({ length: Math.ceil(rows.length / size) }, (_, index) =>
    rows.slice(index * size, (index + 1) * size),
  );
}

/** Why a review shows no Team: it has not opened, or its items are deleted. */
function emptyText(review: AccessReview, today: string): string {
  if (review.status === 'opening') {
    return daysLeft(istanbulDay(review.opensAt), today) > 0
      ? `${endLabel(review.opensAt)} tarihinde açılacak`
      : 'Liste hazırlanıyor';
  }
  if (review.status !== 'closed') return 'Yanıtlayacağın kimse yok';
  if (!review.openedAt) return 'Bu dönem açılmadan kapandı';
  return review.closedAt && daysLeft(today, istanbulDay(review.closedAt)) >= ITEMS_KEPT_DAYS
    ? 'Bu dönemin kayıtları silindi'
    : 'Kayıt yok';
}

/**
 * Erişim gözden geçirme: whoever may change a Team's members says of each one whether they stay.
 * The open review, or the last one, Team by Team; the answers are marked first and sent with
 * Kaydet. DK reads without a button, and nobody answers for themselves. core carries the
 * removals out when the review closes, or before when the reviewer asks.
 */
export function AccessReviews() {
  const capabilities = useCapabilities();
  const { user } = useAuth();
  const can = capabilities.status === 'ready' ? (capabilities.data.can ?? {}) : {};
  const canWrite = can['group.write'] === true;
  const readsAll = can['group.read'] === true;
  const correctCount = useCorrectPendingReviewItems();
  const notify = useNotify();
  const { add: toast } = useToast();
  const [confirm, confirmDialog] = useConfirm();
  const search = useSearchParams();
  const [params, setParams] = useListParams();

  const [state, setState] = useState<ReviewsState>({ status: 'loading' });
  const [today, setToday] = useState(() => todayInTurkey());
  const [read, setRead] = useState<{ of: string; items: ReviewItemsState } | null>(null);
  /** The marked answers, and the review they are for. */
  const [marked, setMarked] = useState<{ of: string; drafts: Drafts } | null>(null);
  const [saving, setSaving] = useState(false);
  const [alert, setAlert] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [terms, setTerms] = useState(0);
  const unsaved = useUnsavedChanges(Boolean(marked?.drafts.size), {
    onDiscard: () => setMarked(null),
  });

  /** What is shown stays until the answer comes; `anew` starts over. Returns what core sent. */
  const load = useCallback(async (anew = false) => {
    if (anew) setState({ status: 'loading' });
    try {
      const reviews = (await accessReviewsApi.list()) ?? [];
      setToday(todayInTurkey());
      setState({ status: 'ready', reviews });
      return reviews;
    } catch (error) {
      if (accessReviewsOff(error)) setState({ status: 'off' });
      else if (error instanceof ProblemError && error.status === 403) {
        setState({ status: 'forbidden' });
      } else {
        const message = reviewProblem(error, 'Dönemler yüklenemedi');
        // What is shown stays, with the answers marked on it
        setState((shown) => (shown.status === 'ready' ? shown : { status: 'failed', message }));
        setAlert(message);
      }
      return null;
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const reviews = state.status === 'ready' ? state.reviews : [];
  const running = reviews.find((review) => review.status !== 'closed');
  const asked = search?.get('review');
  const review = reviews.find((row) => row.id === asked) ?? running ?? reviews[0];
  const reviewId = review?.id;
  const open = review?.status === 'open';
  const drafts = marked && marked.of === reviewId ? marked.drafts : NO_DRAFTS;

  const deleted = Boolean(review?.summary && !review.targets.length);
  const targets = useMemo(
    () => (deleted ? review?.summary?.targets : review?.targets) ?? [],
    [review, deleted],
  );
  // Whoever answers for one Team goes straight to its people
  const only = !deleted && targets.length === 1 ? targets[0] : undefined;
  const target = deleted
    ? undefined
    : (only ?? targets.find((row) => params.panel && targetKey(row) === params.panel));
  const shownKey = target ? targetKey(target) : null;

  // The menu's count is a hint; the page has just read it
  const pending = open ? review.pending : undefined;
  useEffect(() => {
    if (pending !== undefined && reviewId === running?.id) correctCount(pending);
  }, [pending, reviewId, running?.id, correctCount]);

  // How many management memberships are handed over on their own page instead
  const seesTerms = showsManagementTerms(capabilities);
  useEffect(() => {
    if (!seesTerms) return;
    let live = true;
    managementMembershipsApi
      .list()
      .then((rows) => live && setTerms(rows?.length ?? 0))
      .catch(() => live && setTerms(0));
    return () => {
      live = false;
    };
  }, [seesTerms]);

  const reading = useRef(0);
  const readItems = useCallback(async (id: string, target: ReviewTarget) => {
    const turn = (reading.current += 1);
    const key = targetKey(target);
    const answer = (items: ReviewItemsState) => {
      if (turn === reading.current) setRead({ of: `${id} ${key}`, items });
    };
    try {
      const rows = await accessReviewsApi.items(id, targetFilter(target));
      answer({ status: 'ready', rows: sortItems(rows.filter((row) => targetKey(row) === key)) });
    } catch (error) {
      answer({ status: 'failed', message: reviewProblem(error, 'Kişiler yüklenemedi') });
    }
  }, []);

  const items: ReviewItemsState =
    read?.of === `${reviewId} ${shownKey}` ? read.items : { status: 'loading' };
  const shown = useRef({ reviewId, target });
  shown.current = { reviewId, target };
  const readShown = useCallback(async () => {
    const now = shown.current;
    if (now.reviewId && now.target) await readItems(now.reviewId, now.target);
  }, [readItems]);
  useEffect(() => {
    if (reviewId && shownKey) void readShown();
  }, [reviewId, shownKey, readShown]);

  // Closing the question or the page ends a removal at the request that is out
  const removal = useRef({ stopped: false });
  useEffect(
    () => () => {
      removal.current.stopped = true;
    },
    [],
  );

  async function refresh() {
    await Promise.all([load(), readShown()]);
  }

  function changeDrafts(of: string, change: (current: Drafts) => Drafts) {
    setMarked((now) => ({ of, drafts: change(now?.of === of ? now.drafts : NO_DRAFTS) }));
  }

  function mark(items: readonly ReviewItem[], decision: ReviewDecision) {
    if (!reviewId || saving) return;
    setAlert(null);
    changeDrafts(reviewId, (current) => {
      const next = new Map(current);
      for (const item of items) {
        // The saved answer again, or the same draft again: nothing to send
        if (item.decision === decision || current.get(item.id)?.decision === decision) {
          next.delete(item.id);
        } else {
          next.set(item.id, { item, decision });
        }
      }
      return next;
    });
  }

  function dropDrafts() {
    const drop = () => setMarked(null);
    if (drafts.size < ASKS_TO_DROP) return drop();
    confirm({
      title: `${drafts.size} kaydedilmemiş karar silinsin mi?`,
      actionLabel: 'Kararları sil',
      onConfirm: drop,
    });
  }

  /**
   * Sends the marked answers, DECISIONS_AT_ONCE a request. core refuses a whole request for one
   * item the reader may no longer answer: the rest of it goes again without those.
   */
  async function save() {
    if (!review || saving || !drafts.size) return;
    setSaving(true);
    setAlert(null);
    const parts = new Map(
      chunks([...drafts.values()], DECISIONS_AT_ONCE).map((part, index) => [String(index), part]),
    );
    const reasons = new Map<string, string>();
    const settled = new Set<string>();
    let saved = 0;
    let ended = 0;
    const send = async (part: { item: ReviewItem; decision: ReviewDecision }[]) => {
      const receipt = await accessReviewsApi.decide(
        review.id,
        part.map(({ item, decision }) => ({ itemId: item.id, decision })),
      );
      saved += receipt.saved;
      ended += receipt.gone?.length ?? 0;
      for (const { item } of part) settled.add(item.id);
    };
    const { refused } = await askEach(
      [...parts.keys()],
      canWrite ? ASKED_AT_ONCE : 1,
      async (key) => {
        const part = parts.get(key)!;
        try {
          await send(part);
        } catch (error) {
          const not = new Set(refusedItems(error));
          const rest = part.filter(({ item }) => !not.has(item.id));
          if (rest.length === part.length) throw error;
          for (const id of not) {
            reasons.set(id, 'Bu kişiye karar veremezsin.');
            settled.add(id);
          }
          if (rest.length) await send(rest);
        }
      },
    );
    for (const [key, error] of refused) {
      const text = reviewProblem(error, 'Karar kaydedilemedi.');
      for (const { item } of parts.get(key)!) if (!settled.has(item.id)) reasons.set(item.id, text);
    }
    if (reasons.size) {
      setAlert(
        refusedByReason(
          [...drafts.values()].map(({ item }) => ({ id: item.id, name: reviewedName(item) })),
          reasons,
        ),
      );
    }
    // Once it takes no answers there is nowhere left to send them
    const over = [...refused.values()].some(
      (error) =>
        error instanceof ProblemError && (error.code === 'review_closed' || error.status === 404),
    );
    changeDrafts(review.id, (current) =>
      over ? NO_DRAFTS : new Map([...current].filter(([id]) => !settled.has(id))),
    );
    if (saved) notify.success(saved === 1 ? 'Karar kaydedildi' : `${saved} karar kaydedildi`);
    if (ended) {
      toast({
        title:
          ended === 1
            ? 'Bir kişinin üyeliği bu arada bitmiş.'
            : `${ended} kişinin üyeliği bu arada bitmiş.`,
        type: 'info',
      });
    }
    await refresh();
    setSaving(false);
  }

  /** Asks, then carries out the reader's own remove answers now, as many requests as it takes. */
  async function askApply() {
    if (!review || saving) return;
    setAlert(null);
    let mine: ReviewItem[];
    try {
      mine = (await accessReviewsApi.items(review.id, { state: 'decided' })).filter(
        (item) => item.decision === 'remove' && item.decidedBy?.id === user?.id && !item.gone,
      );
    } catch (error) {
      setAlert(reviewProblem(error, 'Kararların okunamadı.'));
      return;
    }
    if (!mine.length) {
      toast({ title: 'Uygulanacak “Çıksın” kararın yok.', type: 'info' });
      return;
    }
    const one = mine.length === 1 ? mine[0]! : null;
    let left = mine.length;
    // Each question has its own: a late answer to a closed one does not go on under the next
    const question = { stopped: false };
    removal.current = question;
    confirm({
      title: one
        ? `${itemName(one)}: ${targetName(one)} erişimi şimdi kaldırılsın mı?`
        : `${mine.length} erişim şimdi kaldırılsın mı?`,
      description: [
        one ? '' : `${targetNames(mine)}: ${nameList([...new Set(mine.map(reviewedName))])}.`,
        one ? 'Kişiye e-postayla bildirilir.' : 'Kişilere e-postayla bildirilir.',
      ]
        .filter(Boolean)
        .join(' '),
      actionLabel: 'Kaldır',
      onCancel: () => {
        question.stopped = true;
      },
      onConfirm: async (answered) => {
        let removed = 0;
        let remaining = left;
        let slowed = false;
        const reasons = new Map<string, string>();
        try {
          for (;;) {
            const receipt = await accessReviewsApi.apply(review.id);
            answered();
            removed += receipt.removed;
            left = Math.max(0, left - receipt.removed - receipt.gone);
            for (const { itemId, outcome } of receipt.notApplied ?? []) {
              reasons.set(itemId, outcomeText(outcome) ?? 'Kaldırılamadı.');
            }
            // Once each one has its answer, what core still counts are the refused ones
            if (!receipt.remaining || left <= reasons.size || question.stopped) break;
            // core slows a Leader's changes down, or comes only to ones it refused
            if (receipt.remaining >= remaining) {
              slowed = true;
              break;
            }
            remaining = receipt.remaining;
          }
        } finally {
          if (removed) {
            notify.success(removed === 1 ? 'Erişim kaldırıldı' : `${removed} erişim kaldırıldı`);
          }
          await refresh();
        }
        const why = refusedByReason(
          mine.map((item) => ({ id: item.id, name: reviewedName(item) })),
          reasons,
        );
        const untried = Math.max(0, left - reasons.size);
        if (why || untried) {
          const rest = slowed
            ? 'Kalanlar için biraz sonra tekrar dene.'
            : untried
              ? `${untried} karar uygulanmadı.`
              : '';
          throw new RemovalsLeft([why, rest].filter(Boolean).join(' '), untried > 0);
        }
      },
      failure: (error) =>
        error instanceof RemovalsLeft ? error.message : reviewProblem(error, 'Kaldırılamadı.'),
      afterFailure: (error) => {
        if (error instanceof RemovalsLeft && !error.again) {
          return {
            title: `${left} erişim kaldırılmadı`,
            description: 'Dönem kapanınca yeniden denenir.',
          };
        }
        if (left === mine.length) return undefined;
        return {
          title: `${left} erişim şimdi kaldırılsın mı?`,
          description: 'Kişilere e-postayla bildirilir.',
        };
      },
    });
  }

  /** Reads the figures again first: others may have answered since. */
  async function askClose() {
    setAlert(null);
    const review = (await load())?.find((row) => row.id === reviewId);
    if (!review || (review.status !== 'open' && review.status !== 'opening')) return;
    const { undecided } = review.counts;
    // The ones refused before are tried again at the close
    const removals = notCarriedOut(review.counts);
    confirm({
      title: 'Dönem şimdi kapatılsın mı?',
      description: [
        review.status === 'opening'
          ? 'Liste henüz hazır değil; dönem açılmadan kapanır.'
          : review.dryRun
            ? 'Artık karar alınmaz. Deneme olduğu için kimse çıkarılmaz.'
            : `${[
                removals
                  ? `${removals} “Çıksın” kararı uygulanır`
                  : 'Uygulanacak “Çıksın” kararı yok',
                undecided ? `${undecided} yanıtsız` : '',
              ]
                .filter(Boolean)
                .join(', ')}.`,
        review.status === 'opening' && review.kind === 'yearly'
          ? 'Yıllık dönem bir saat içinde yeniden başlar.'
          : 'Geri açılamaz.',
      ].join(' '),
      actionLabel: 'Dönemi kapat',
      onConfirm: async () => {
        await accessReviewsApi.close(review.id);
        notify.success('Dönem kapatıldı');
        await refresh();
      },
      failure: (error) => reviewProblem(error, 'Kapatılamadı.'),
    });
  }

  if (state.status === 'off') return <StateCard title={`${TITLE} kapalı`} level={1} />;
  if (state.status === 'forbidden') return <Forbidden pageTitle={TITLE} />;
  if (state.status === 'loading') return <StateCard title="Yükleniyor…" isLoading />;

  // Whoever reads every Group may still lead a Team of their own (DK)
  const answers =
    open &&
    (canWrite ||
      !readsAll ||
      review.pending > 0 ||
      (capabilities.status === 'ready' && Boolean(capabilities.data.accessReview)));
  const applying = review?.status === 'closing' && !review.dryRun;
  const removals = [...drafts.values()].filter(({ decision }) => decision === 'remove').length;
  const start =
    canWrite && state.status === 'ready' && !running ? (
      <Command
        primary
        icon={CalendarPlus}
        label="Gözden geçirme başlat"
        onClick={() => setStarting(true)}
      />
    ) : null;
  const reload = (
    <Command
      icon={RefreshCw}
      label="Yenile"
      onClick={() => {
        setAlert(null);
        void refresh();
      }}
    />
  );
  const drawer = (
    <StartReviewDrawer
      open={starting}
      trial={
        capabilities.status === 'ready' && capabilities.data.features?.accessReviewsTrial === true
      }
      onClose={() => setStarting(false)}
      onStarted={() => {
        setStarting(false);
        notify.success('Gözden geçirme başlatıldı');
        if (asked) unsaved.leave(ACCESS_REVIEWS_HREF);
        void load(true);
      }}
    />
  );

  if (!review) {
    return (
      <ListPage
        title={TITLE}
        commands={
          <CommandBar label="Dönem komutları">
            {start}
            {reload}
          </CommandBar>
        }
      >
        {state.status === 'failed' ? (
          <EmptyState
            kind="failed"
            title={state.message}
            onRetry={() => {
              setAlert(null);
              void load(true);
            }}
          />
        ) : (
          <EmptyState kind="first-use" title="Henüz gözden geçirme yok" />
        )}
        {drawer}
      </ListPage>
    );
  }

  const counts = deleted
    ? targets.reduce(
        (sum, row) => ({
          keep: sum.keep + row.keep,
          remove: sum.remove + row.remove,
          undecided: sum.undecided + row.undecided,
          gone: sum.gone + row.gone,
          removed: sum.removed + row.removed,
          skipped: sum.skipped + row.skipped,
          failed: sum.failed + row.failed,
        }),
        { keep: 0, remove: 0, undecided: 0, gone: 0, removed: 0, skipped: 0, failed: 0 },
      )
    : review.counts;
  const missing = review.missingApps ?? [];

  const frame: ReviewFrame = {
    title: TITLE,
    badge: <StatusChip {...reviewStatus(review.status)} />,
    commands: (
      <CommandBar label="Dönem komutları">
        {drafts.size ? (
          <>
            <Command
              primary
              icon={Save}
              label={
                saving
                  ? 'Kaydediliyor…'
                  : `Kaydet (${drafts.size}${removals ? ` · ${removals} Çıksın` : ''})`
              }
              disabled={saving}
              onClick={() => void save()}
            />
            <Command icon={Undo2} label="Vazgeç" disabled={saving} onClick={dropDrafts} />
          </>
        ) : (
          <>
            {start}
            {reload}
            {answers && !review.dryRun && review.counts.remove > 0 ? (
              <Command
                icon={UserMinus}
                label="Çıksın kararlarımı uygula"
                onClick={() => void askApply()}
              />
            ) : null}
            {canWrite && (open || review.status === 'opening') ? (
              <Command icon={Lock} label="Dönemi kapat" onClick={() => void askClose()} />
            ) : null}
          </>
        )}
      </CommandBar>
    ),
    summary: (
      <div className="flex flex-col gap-3">
        <SummaryStrip
          items={[
            { key: 'period', label: 'Dönem', value: reviewPeriod(review) },
            ...(open
              ? [
                  { key: 'left', label: 'Kalan', value: reviewTimeLeft(review.closesAt, today) },
                  { key: 'progress', label: 'Yanıtlanan', value: reviewProgress(counts) },
                  { key: 'remove', label: 'Çıksın', value: notCarriedOut(counts) },
                  ...(answers
                    ? [{ key: 'pending', label: 'Seni bekleyen', value: review.pending }]
                    : []),
                ]
              : targets.length
                ? [
                    { key: 'keep', label: 'Kalsın', value: counts.keep },
                    ...(applying
                      ? [{ key: 'waiting', label: 'Uygulanacak', value: counts.remove }]
                      : []),
                    { key: 'removed', label: 'Çıkarılan', value: counts.removed },
                    { key: 'not', label: 'Çıkarılmayan', value: notCarriedOut(counts, applying) },
                    { key: 'undecided', label: 'Yanıtsız', value: counts.undecided },
                  ]
                : []),
          ]}
        />
        {review.dryRun ? (
          <p className={`${TEXT_SECONDARY} text-warning`}>Deneme: kararlar kimseyi çıkarmaz.</p>
        ) : null}
        {missing.length ? (
          <Notice
            tone="warning"
            title={`Dönem dışında kalan: ${missing.map((app) => app.appName || app.clientId).join(', ')}`}
          >
            Keycloak’ta istemcisi bulunamadı.
          </Notice>
        ) : null}
        {terms ? (
          <p className={`${TEXT_SECONDARY} text-subtle-foreground`}>
            {terms} yönetim üyeliği{' '}
            <Link
              href="/management-memberships"
              className="text-foreground underline underline-offset-4"
            >
              Dönem devri
            </Link>{' '}
            sayfasında.
          </p>
        ) : null}
      </div>
    ),
    periods:
      reviews.length > 1 ? (
        <Select
          aria-label="Dönem"
          className="w-56"
          value={review.id}
          onChange={(change) =>
            unsaved.leave(
              `${ACCESS_REVIEWS_HREF}?review=${encodeURIComponent(change.target.value)}`,
            )
          }
        >
          {reviews.map((row) => (
            <option key={row.id} value={row.id}>
              {reviewPeriod(row)}
            </option>
          ))}
        </Select>
      ) : null,
    alert: alert ? (
      <p role="alert" className="text-destructive text-sm break-words">
        {alert}
      </p>
    ) : null,
  };

  return (
    <>
      {target ? (
        <ReviewItems
          key={`${review.id} ${shownKey}`}
          frame={frame}
          target={target}
          items={items}
          open={open}
          closed={review.status === 'closed'}
          saving={saving}
          drafts={drafts}
          onMark={mark}
          onBack={only ? undefined : () => setParams({ panel: null, q: '', view: 'all', page: 1 })}
          onRetry={() => void readItems(review.id, target)}
        />
      ) : (
        <ReviewTargets
          key={review.id}
          frame={frame}
          targets={targets}
          open={open}
          applying={applying}
          empty={emptyText(review, today)}
          params={params}
          setParams={setParams}
          onOpen={
            deleted
              ? undefined
              : (row) => setParams({ panel: targetKey(row), q: '', view: 'all', page: 1 })
          }
        />
      )}
      {drawer}
      {confirmDialog}
      {unsaved.dialog}
    </>
  );
}
