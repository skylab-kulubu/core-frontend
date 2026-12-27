'use client';

import { Button, Card } from '@skylab-kulubu/skylcn-ui';
import { Check, X } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { DrawerProblem } from '@/components/chrome/DrawerProblem';
import { StatusChip } from '@/components/chrome/StatusChip';
import { useFocusAfterRetry } from '@/components/modules/use-focus-after-retry';
import { useSiteAnswer, type SiteAsk } from '@/components/news/use-site-answer';
import {
  newsApi,
  type NewsCapabilities,
  type NewsPeople,
  type NewsSiteRequest,
  type NewsSurfaceRequest,
  type NewsView,
} from '@/lib/api/news';
import {
  SITE_REQUEST_STATE,
  declinedBefore,
  leftSites,
  outcomeText,
  personName,
  siteRequestReason,
  unaskedSites,
} from '@/lib/news-ui';
import { BUTTON_TEXT, TEXT_SECONDARY } from '@/lib/ui/type-scale';

const WHEN = new Intl.DateTimeFormat('tr-TR', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Europe/Istanbul',
});

function when(raw?: string | null): string {
  if (!raw) return '';
  const at = new Date(raw);
  return Number.isNaN(at.getTime()) ? '' : WHEN.format(at);
}

/** "Yanıtlayan: Ad Soyad · 23 Ara 2026 14:00", or since when the site is asked. */
export function siteAnswerLine(
  request: Pick<NewsSurfaceRequest, 'state' | 'askedAt' | 'decidedAt' | 'decidedBy'>,
  people: NewsPeople | undefined,
): string {
  if (request.state === 'waiting') return `Soruldu: ${when(request.askedAt)}`;
  const by = personName(people, request.decidedBy);
  return [by === '—' ? '' : by, when(request.decidedAt)].filter(Boolean).join(' · ');
}

/**
 * What the audit record says of the sites once nothing waits: those that do not show the published
 * version (news-ui leftSites) and those that declined the one that came back (declinedBefore);
 * none over an older core, or while nothing was decided yet. A failed read shows none: the
 * history says it.
 */
function useLeftSites(view: NewsView, enabled: boolean) {
  const [left, setLeft] = useState<{
    sites: NewsSurfaceRequest[];
    declined: NewsSurfaceRequest[];
    people?: NewsPeople;
  }>({ sites: [], declined: [] });
  // Not at every autosave: the versions decided alone say it
  const { id, publication, live, pending, lastDecided } = view;
  const shown = useRef({ live, publication, pending, lastDecided });
  shown.current = { live, publication, pending, lastDecided };
  const liveNumber = live?.number;
  const waits = Boolean(pending);
  const backNumber = lastDecided?.number;
  useEffect(() => {
    if (!enabled) return undefined;
    let cancelled = false;
    newsApi.events(id).then(
      (list) => {
        if (cancelled) return;
        const events = list.items ?? [];
        const sites = leftSites(shown.current, events);
        const declined = declinedBefore(shown.current, events).filter(
          (row) => !sites.some((site) => site.surface === row.surface),
        );
        setLeft({ sites, declined, people: list.people });
      },
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
  }, [id, liveNumber, publication, waits, backNumber, enabled]);
  return left;
}

/**
 * Site yanıtları: what each Team's site a version asks for answered, with its reason, for whoever
 * reads the News. Who core lets answer for the site (its Leaders, YK in their place) answers here
 * too, a site nobody asked included, while the version waits for YK. Once it is decided, the sites
 * that do not show it or declined it.
 */
export function NewsSiteRequests({
  view,
  news,
  surfaceName,
  onAnswered,
  onStale,
  onRefresh,
}: {
  view: NewsView;
  news: NewsCapabilities;
  surfaceName: (key: string) => string;
  /** Shows the answer and reads the sites again; what is being typed on the page stays. */
  onAnswered: (answer: NewsSiteRequest) => Promise<void>;
  onStale: (message: string) => Promise<void>;
  /** Reads the sites again, and nothing else. */
  onRefresh: () => Promise<void>;
}) {
  const pending = view.pending;
  const requests = pending?.surfaceRequests ?? [];
  const decidedOnce = Boolean(view.live || (!pending && view.lastDecided));
  const left = useLeftSites(view, news.sites !== undefined && decidedOnce);
  const answer = useSiteAnswer({ onAnswered, onStale });
  const ids = useId();
  const unasked = unaskedSites(pending);
  // core leaves its word out while it cannot read the Teams: nobody answers until then
  const unread = Boolean(
    news.sites?.length && pending?.state === 'in_review' && !pending.surfaceOutcomes,
  );
  const [reads, setReads] = useState(false);
  // The button goes with its line: once that is drawn, the keyboard is on the card
  const { place: card, ask: askAgain, arrived } = useFocusAfterRetry();
  useEffect(() => {
    if (!reads) arrived();
  }, [reads, arrived]);
  async function refresh() {
    setReads(true);
    await askAgain(onRefresh);
    setReads(false);
  }
  if (!requests.length && !unasked.length && !unread && !left.sites.length && !left.declined.length)
    return null;

  const showsLive = view.publication === 'live';
  /** A site's line; without a request, one nobody asked. */
  const row = (
    surface: string,
    request: NewsSurfaceRequest | null,
    people: NewsPeople | undefined,
    open: boolean,
  ) => {
    const state = request
      ? (SITE_REQUEST_STATE[request.state] ?? { chip: 'neutral' as const, label: request.state })
      : { chip: 'neutral' as const, label: 'Sorulmadı' };
    const outcome = open
      ? pending?.surfaceOutcomes?.find((one) => one.surface === surface)
      : undefined;
    // Accepted, and left out all the same: the site's Team is gone
    const reason =
      request?.state === 'accepted' && outcome?.drops
        ? outcomeText(outcome)
        : request
          ? siteRequestReason(request)
          : null;
    const line = `${ids}-${surface}`;
    const ask: SiteAsk = {
      newsId: view.id,
      versionId: pending?.id ?? '',
      title: pending?.title ?? '',
      surface,
      siteName: surfaceName(surface),
      onSite:
        showsLive &&
        Boolean((view.live?.approvedSurfaces ?? view.live?.surfaces)?.includes(surface)),
      focus: () => document.getElementById(line),
    };
    const answers = Boolean(outcome?.canAnswer);
    const error = answer.errorOf(ask);
    return (
      <li
        key={surface}
        className="border-border-subtle flex flex-wrap items-center gap-x-3 gap-y-2 border-t py-2 first:border-t-0 first:pt-0 last:pb-0"
      >
        <div className="min-w-48 flex-1 space-y-0.5">
          <p
            id={open ? line : undefined}
            tabIndex={open ? -1 : undefined}
            className="text-foreground focus-visible:ring-ring flex flex-wrap items-center gap-2 rounded-sm text-sm outline-hidden focus-visible:ring-2"
          >
            {ask.siteName}
            <StatusChip kind={state.chip} label={state.label} />
          </p>
          {reason ? (
            <p className={`text-secondary-foreground break-words ${TEXT_SECONDARY}`}>{reason}</p>
          ) : null}
          <p className={`text-subtle-foreground ${TEXT_SECONDARY}`}>
            {request ? siteAnswerLine(request, people) : 'Kabul edilmezse burada yayımlanmaz.'}
          </p>
          {error ? <DrawerProblem>{error}</DrawerProblem> : null}
        </div>
        {answers ? (
          <div className="flex flex-wrap gap-1.5">
            {request?.state === 'declined' ? null : (
              <Button
                type="button"
                size="sm"
                variant="outline"
                className={BUTTON_TEXT}
                aria-label={`${ask.siteName}: geri çevir`}
                disabled={answer.busy}
                onClick={() => answer.decline(ask)}
              >
                <X aria-hidden />
                Geri çevir
              </Button>
            )}
            {request?.state === 'accepted' ? null : (
              <Button
                type="button"
                size="sm"
                variant="outline"
                className={BUTTON_TEXT}
                aria-label={`${ask.siteName}: kabul et`}
                disabled={answer.busy}
                onClick={() => answer.accept(ask)}
              >
                <Check aria-hidden />
                Kabul et
              </Button>
            )}
          </div>
        ) : null}
      </li>
    );
  };

  return (
    <Card
      ref={card}
      tabIndex={-1}
      className="focus-visible:ring-ring gap-2 p-3 outline-hidden focus-visible:ring-2"
      role="region"
      aria-label="Site yanıtları"
    >
      {requests.length || unasked.length ? (
        <>
          <p className="text-foreground text-sm font-medium">Site yanıtları</p>
          <ul>
            {requests.map((request) => row(request.surface, request, view.people, true))}
            {unasked.map((surface) => row(surface, null, view.people, true))}
          </ul>
        </>
      ) : null}
      {unread ? (
        <div className="flex flex-wrap items-center gap-2">
          <p className={`text-secondary-foreground ${TEXT_SECONDARY}`}>
            Site yanıtları şu an verilemiyor.
          </p>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className={BUTTON_TEXT}
            pending={reads}
            onClick={() => void refresh()}
          >
            Yenile
          </Button>
        </div>
      ) : null}
      {left.declined.length ? (
        <>
          <p className="text-foreground text-sm font-medium">Geri dönen sürümü kabul etmeyenler</p>
          <ul>{left.declined.map((one) => row(one.surface, one, left.people, false))}</ul>
        </>
      ) : null}
      {left.sites.length ? (
        <>
          <p className="text-foreground text-sm font-medium">Yayında olmadığı siteler</p>
          <ul>{left.sites.map((one) => row(one.surface, one, left.people, false))}</ul>
        </>
      ) : null}
      {answer.dialog}
    </Card>
  );
}
