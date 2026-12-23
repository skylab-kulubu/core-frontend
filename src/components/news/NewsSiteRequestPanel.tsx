'use client';

import { Button } from '@skylab-kulubu/skylcn-ui';
import { Check, X } from 'lucide-react';
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { DrawerProblem } from '@/components/chrome/DrawerProblem';
import { SidePanel } from '@/components/chrome/SidePanel';
import { StatusChip } from '@/components/chrome/StatusChip';
import type { Flash } from '@/components/news/FlashNotice';
import { useMediaInfo } from '@/components/news/NewsMediaFields';
import { NewsPreview } from '@/components/news/NewsPreview';
import { siteAnswerLine } from '@/components/news/NewsSiteRequests';
import { useSiteAnswer, type SiteAsk } from '@/components/news/use-site-answer';
import {
  newsApi,
  type NewsPeople,
  type NewsPreview as NewsProjection,
  type NewsSiteRequest,
} from '@/lib/api/news';
import {
  KIND_LABEL,
  KIND_UNTITLED,
  SITE_REQUEST_STATE,
  newsProblemMessage,
  siteRequestReason,
  teamLabel,
} from '@/lib/news-ui';
import { BUTTON_TEXT, TEXT_SECONDARY } from '@/lib/ui/type-scale';

/** The version asked, read through the site's own preview: its Leaders may not read the News. */
function AskedVersion({ request }: { request: NewsSiteRequest }) {
  const { newsId, versionId, site, kind } = request;
  const [state, setState] = useState<{ data?: NewsProjection; error?: string }>({});
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let cancelled = false;
    setState({});
    newsApi.siteRequestPreview(newsId, site.key).then(
      (data) => {
        if (!cancelled) setState({ data });
      },
      (err) => {
        if (!cancelled) setState({ error: newsProblemMessage(err, 'Önizleme açılamadı') });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [newsId, versionId, site.key, attempt]);
  const { data, error } = state;
  const ids = useMemo(
    () => [
      ...(data?.cover ? [data.cover.mediaId] : []),
      ...(data?.gallery ?? []).map((photo) => photo.mediaId),
    ],
    [data],
  );
  const { info } = useMediaInfo(ids);
  const retry = useCallback(() => setAttempt((value) => value + 1), []);
  if (error) {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <p role="alert" className={`text-destructive ${TEXT_SECONDARY}`}>
          {error}
        </p>
        <Button type="button" size="sm" variant="outline" className={BUTTON_TEXT} onClick={retry}>
          Tekrar dene
        </Button>
      </div>
    );
  }
  if (!data) {
    return <p className={`text-subtle-foreground ${TEXT_SECONDARY}`}>Önizleme hazırlanıyor…</p>;
  }
  return <NewsPreview kind={kind} data={data} info={info} />;
}

/**
 * A version that asks for the person's site, beside the queue: whose it is, its preview and the
 * answer, which may change until YK decides. No link to the News: another Team's is not theirs to
 * read. DK sees the same without the buttons.
 */
export function NewsSiteRequestPanel({
  request,
  people,
  notice,
  onClose,
  onPrev,
  onNext,
  onAnswered,
  onStale,
}: {
  request: NewsSiteRequest | null;
  people: NewsPeople;
  /** What changed while the panel was open, such as a newer version. */
  notice: Flash | null;
  onClose: () => void;
  onPrev?: () => void;
  onNext?: () => void;
  onAnswered: (answer: NewsSiteRequest) => Promise<void>;
  onStale: (message: string, ask: SiteAsk) => Promise<void>;
}) {
  const answer = useSiteAnswer({ onAnswered, onStale });
  const line = `${useId()}-state`;
  const told = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (notice) told.current?.scrollIntoView?.({ block: 'nearest' });
  }, [notice]);
  const siteName = request?.site.name || request?.site.key || '';
  const title = request ? request.title || KIND_UNTITLED[request.kind] : '';
  const ask: SiteAsk | null = request
    ? {
        newsId: request.newsId,
        versionId: request.versionId,
        title,
        surface: request.site.key,
        siteName,
        onSite: request.onSite,
        focus: () => document.getElementById(line),
      }
    : null;
  const error = ask ? answer.errorOf(ask) : null;
  const state = request ? SITE_REQUEST_STATE[request.state] : null;
  const reason = request ? siteRequestReason(request) : null;
  return (
    <SidePanel
      open={request !== null}
      onClose={onClose}
      title={siteName ? `${siteName} isteği` : 'Site isteği'}
      onPrev={onPrev}
      onNext={onNext}
    >
      {request && ask ? (
        <>
          <div className="space-y-1">
            <p
              id={line}
              tabIndex={-1}
              className="text-foreground focus-visible:ring-ring flex flex-wrap items-center gap-2 rounded-sm text-sm outline-hidden focus-visible:ring-2"
            >
              {KIND_LABEL[request.kind]} · {teamLabel(request.ownerTeam)}
              <StatusChip kind={state?.chip ?? 'neutral'} label={state?.label ?? request.state} />
            </p>
            {reason ? (
              <p className={`text-secondary-foreground break-words ${TEXT_SECONDARY}`}>{reason}</p>
            ) : null}
            <p className={`text-subtle-foreground ${TEXT_SECONDARY}`}>
              {siteAnswerLine(request, people)}
            </p>
            {request.onSite ? (
              <p className={`text-secondary-foreground ${TEXT_SECONDARY}`}>
                Önceki sürümü sitede; YK bunu onaylayana kadar öyle kalır.
              </p>
            ) : null}
          </div>
          {notice ? (
            <p ref={told} role="status" className={`text-warning scroll-my-4 ${TEXT_SECONDARY}`}>
              {notice.text}
            </p>
          ) : null}
          {request.canAnswer ? (
            <div className="space-y-1.5">
              <div className="flex flex-wrap gap-1.5">
                {request.state === 'accepted' ? null : (
                  <Button
                    type="button"
                    size="sm"
                    variant="primary"
                    className={BUTTON_TEXT}
                    pending={answer.busy}
                    onClick={() => answer.accept(ask)}
                  >
                    <Check aria-hidden />
                    Kabul et
                  </Button>
                )}
                {request.state === 'declined' ? null : (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className={BUTTON_TEXT}
                    disabled={answer.busy}
                    onClick={() => answer.decline(ask)}
                  >
                    <X aria-hidden />
                    Geri çevir
                  </Button>
                )}
              </div>
              <p className={`text-subtle-foreground ${TEXT_SECONDARY}`}>
                YK onaylarsa yayımlanır. O zamana kadar yanıtını değiştirebilirsin.
              </p>
              {error ? <DrawerProblem>{error}</DrawerProblem> : null}
            </div>
          ) : null}
          <AskedVersion request={request} />
        </>
      ) : null}
      {answer.dialog}
    </SidePanel>
  );
}
