'use client';

import { Button, Card } from '@skylab-kulubu/skylcn-ui';
import { Check, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { StatusChip } from '@/components/chrome/StatusChip';
import { useSiteAnswer, type SiteAsk } from '@/components/news/use-site-answer';
import {
  newsApi,
  type NewsCapabilities,
  type NewsPeople,
  type NewsSurfaceRequest,
  type NewsView,
} from '@/lib/api/news';
import { SITE_REQUEST_STATE, leftSites, personName, siteRequestReason } from '@/lib/news-ui';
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
 * The audit record's sites that do not show the published version (news-ui leftSites); none over
 * an older core, or while nothing was decided yet. A failed read shows none: the history says it.
 */
function useLeftSites(view: NewsView, enabled: boolean) {
  const [left, setLeft] = useState<{ sites: NewsSurfaceRequest[]; people?: NewsPeople }>({
    sites: [],
  });
  // Not at every autosave: the published version alone decides
  const { id, publication, live } = view;
  const shown = useRef({ live, publication });
  shown.current = { live, publication };
  const liveNumber = live?.number;
  useEffect(() => {
    if (!enabled) return undefined;
    let cancelled = false;
    newsApi.events(id).then(
      (list) => {
        if (!cancelled)
          setLeft({ sites: leftSites(shown.current, list.items ?? []), people: list.people });
      },
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
  }, [id, liveNumber, publication, enabled]);
  return left;
}

/**
 * Site yanıtları: what each Team's site a version asks for answered, with its reason, for whoever
 * reads the News. Who answers for the site (its Leaders, YK in their place) answers here too,
 * while the version waits for YK. For a published version, the sites that do not show it.
 */
export function NewsSiteRequests({
  view,
  news,
  surfaceName,
  onReload,
}: {
  view: NewsView;
  news: NewsCapabilities;
  surfaceName: (key: string) => string;
  onReload: (flash?: string) => void;
}) {
  const pending = view.pending;
  const requests = pending?.surfaceRequests ?? [];
  const decidedOnce = Boolean(view.live || (!pending && view.lastDecided));
  const left = useLeftSites(view, news.sites !== undefined && decidedOnce);
  const answer = useSiteAnswer({ onAnswered: () => onReload(), onStale: onReload });
  if (!requests.length && !left.sites.length) return null;

  const answers = (surface: string) =>
    pending?.state === 'in_review' && Boolean(news.sites?.some((site) => site.key === surface));
  const row = (request: NewsSurfaceRequest, people: NewsPeople | undefined, open: boolean) => {
    const state = SITE_REQUEST_STATE[request.state];
    const reason = siteRequestReason(request);
    const ask: SiteAsk = {
      newsId: view.id,
      versionId: pending?.id ?? '',
      title: pending?.title ?? '',
      surface: request.surface,
      siteName: surfaceName(request.surface),
    };
    return (
      <li
        key={`${open ? 'pending' : 'live'}-${request.surface}`}
        className="border-border-subtle flex flex-wrap items-center gap-x-3 gap-y-2 border-t py-2 first:border-t-0 first:pt-0 last:pb-0"
      >
        <div className="min-w-48 flex-1 space-y-0.5">
          <p className="text-foreground flex flex-wrap items-center gap-2 text-sm">
            {ask.siteName}
            <StatusChip kind={state?.chip ?? 'neutral'} label={state?.label ?? request.state} />
          </p>
          {reason ? (
            <p className={`text-secondary-foreground break-words ${TEXT_SECONDARY}`}>{reason}</p>
          ) : null}
          <p className={`text-subtle-foreground ${TEXT_SECONDARY}`}>
            {siteAnswerLine(request, people)}
          </p>
        </div>
        {open && answers(request.surface) ? (
          <div className="flex flex-wrap gap-1.5">
            {request.state === 'declined' ? null : (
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
            {request.state === 'accepted' ? null : (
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
    <Card className="gap-2 p-3" role="region" aria-label="Site yanıtları">
      {requests.length ? (
        <>
          <p className="text-foreground text-sm font-medium">Site yanıtları</p>
          <ul>{requests.map((request) => row(request, view.people, true))}</ul>
        </>
      ) : null}
      {left.sites.length ? (
        <>
          <p className="text-foreground text-sm font-medium">Yayında olmadığı siteler</p>
          <ul>{left.sites.map((request) => row(request, left.people, false))}</ul>
        </>
      ) : null}
      {answer.error ? (
        <p role="alert" className={`text-destructive ${TEXT_SECONDARY}`}>
          {answer.error}
        </p>
      ) : null}
      {answer.dialog}
    </Card>
  );
}
