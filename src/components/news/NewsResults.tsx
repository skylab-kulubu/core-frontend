'use client';

import { Skeleton, StatCard } from '@skylab-kulubu/skylcn-ui';
import type { ReactNode } from 'react';
import { ObjectCard } from '@/components/chrome/object-page/ObjectPage';
import { LoadError } from '@/components/chrome/LoadError';
import { EmptyState } from '@/components/chrome/PageState';
import { HorizontalBars, LineChart } from '@/components/chrome/PanelChart';
import { ChannelLink, OpenShortLink } from '@/components/news/NewsShortLink';
import type { RecordMeasures } from '@/components/news/use-news-measures';
import { useNewsShortLink } from '@/components/news/use-news-short-link';
import type { NewsKind } from '@/lib/api/news';
import type { NewsEmailMeasure, NewsLinkMeasure } from '@/lib/api/news-measures';
import { KIND_LABEL } from '@/lib/news-ui';
import { dayLabel, sourceLabel } from '@/lib/short-link-list';
import { percentText } from '@/lib/team-report';
import { TEXT_SECONDARY } from '@/lib/ui/type-scale';

const READ_AT = new Intl.DateTimeFormat('tr-TR', {
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'Europe/Istanbul',
});

/** Why a count of people is not there: too few to give, or not known. */
const withheldPeople = (smallGroup: boolean) =>
  smallGroup ? '10 kişiden az, gösterilmiyor' : 'Bilinmiyor';

/**
 * Why a count of clicks is not there. core also withholds a large one that would give a small one
 * away (31 QR clicks of 40 tell of the other nine), so this gives no size.
 */
const withheldClicks = (smallGroup: boolean) => (smallGroup ? 'Gösterilmiyor' : 'Bilinmiyor');

/** A card's count of people, or in its place, smaller, why there is none; 0 is a count. */
function count(value: number | null | undefined, smallGroup = false): ReactNode {
  return typeof value === 'number' ? value : <InPlace>{withheldPeople(smallGroup)}</InPlace>;
}

/** A share that is not none never reads as "%0". */
export function shareText(part: number, whole: number): string {
  return part > 0 && part / whole < 0.01 ? "%1'den az" : percentText(part / whole);
}

/** The chart of the channels; the link's own choice of one is below it. */
const BY_CHANNEL = 'Kanala göre tıklama';

/** Whose clicks they are when there is no shared link: those of its sharers' own. */
const ALL_LINKS: Record<NewsKind, string> = {
  haber: 'Haberin bütün kısa linkleri sayılır.',
  duyuru: 'Duyurunun bütün kısa linkleri sayılır.',
};

const NO_RESULTS = 'Henüz sonuç yok';

/** Words in a card where its number would be. */
export function InPlace({ children }: { children: ReactNode }) {
  return (
    <span className={`text-secondary-foreground block font-normal ${TEXT_SECONDARY}`}>
      {children}
    </span>
  );
}

/**
 * "Sonuçlar": what came of a published News, in counts, no person shown or named; and, while it
 * is on the sites (`live`), the Short link its sharers use, to open when there is none.
 */
export function NewsResults({
  results,
  newsId,
  kind,
  live,
  mayCreate,
}: {
  results: RecordMeasures & { retry: () => void };
  newsId: string | null;
  kind: NewsKind;
  live: boolean;
  /** Whether the person may open Short links. */
  mayCreate: boolean;
}) {
  const shared = useNewsShortLink(live ? newsId : null);
  if (results.status === 'failed') {
    return <EmptyState kind="failed" title="Sonuçlar yüklenemedi" onRetry={results.retry} />;
  }
  if (results.status === 'loading') {
    return (
      <div role="status" aria-label="Yükleniyor" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-20 rounded-lg" />
        ))}
      </div>
    );
  }
  const { email, links } =
    results.status === 'ready' ? results.measures : { email: null, links: null };
  const clicked = links && links.total > 0 ? links : null;
  const linkPlace = (): ReactNode => {
    // A News without a link has no `links`: then only who may open one has something to see
    if (!links && (!mayCreate || results.status === 'older')) return null;
    if (!live) {
      return (
        <p className={`text-secondary-foreground ${TEXT_SECONDARY}`}>
          {KIND_LABEL[kind]} yayında değil
        </p>
      );
    }
    switch (shared.status) {
      case 'reading':
        return (
          <div role="status" aria-label="Yükleniyor">
            <Skeleton className={links ? 'h-42 max-w-md rounded-lg' : 'h-9 w-44 rounded-lg'} />
          </div>
        );
      case 'ready':
        return <ChannelLink link={shared.link} focus={shared.made} />;
      case 'none':
        return mayCreate ? <OpenShortLink open={shared.open} /> : null;
      case 'failed':
        return <LoadError title="Kısa link okunamadı" onRetry={shared.retry} />;
      default:
        return null;
    }
  };
  const link = linkPlace();
  if (!email && !links && !link) return <EmptyState kind="first-use" title={NO_RESULTS} />;
  return (
    <div className="space-y-4">
      {email || links ? (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {email ? <EmailCards email={email} /> : null}
          {links ? (
            <StatCard
              label="Kısa link tıklaması"
              value={links.total}
              hint={`QR: ${links.scans?.toLocaleString('tr-TR') ?? withheldClicks(links.smallGroup)}`}
            />
          ) : null}
        </div>
      ) : (
        <p className={`text-secondary-foreground ${TEXT_SECONDARY}`}>{NO_RESULTS}</p>
      )}
      {email && email.sends > 0 ? (
        <p
          className={`text-muted-foreground flex flex-wrap justify-between gap-x-4 ${TEXT_SECONDARY}`}
        >
          {typeof email.openers === 'number' ? (
            <span>Açan: {email.openers.toLocaleString('tr-TR')}. Eksik sayılır.</span>
          ) : null}
          <span>E-posta sayıları: {READ_AT.format(new Date(email.readAt))}</span>
        </p>
      ) : null}
      {link || clicked ? (
        <ObjectCard title="Kısa link">
          {clicked ? <LinkCharts links={clicked} /> : null}
          {/* Last: read on its own, it moves nothing when it comes */}
          {link}
          {clicked && shared.status === 'none' ? (
            <p className={`text-secondary-foreground ${TEXT_SECONDARY}`}>{ALL_LINKS[kind]}</p>
          ) : null}
        </ObjectCard>
      ) : null}
    </div>
  );
}

function EmailCards({ email }: { email: NewsEmailMeasure }) {
  if (email.sends === 0) {
    return <StatCard label="Gönderilen" value={<InPlace>E-posta gönderilmedi</InPlace>} />;
  }
  const { clickers, tracked } = email;
  return (
    <>
      <StatCard label="Gönderilen" value={email.sent} />
      <StatCard label="Ulaşmayan" value={count(email.undelivered)} />
      <StatCard
        label="Bağlantıya tıklayan"
        value={count(clickers, email.smallGroup)}
        hint={
          clickers !== null && tracked
            ? `Takip edilen ${tracked.toLocaleString('tr-TR')} kişide ${shareText(clickers, tracked)}`
            : undefined
        }
      />
    </>
  );
}

/** The Short links' clicks by day and by channel; one that is not given says so, with no chart. */
function LinkCharts({ links }: { links: NewsLinkMeasure }) {
  const daily = (links.daily ?? []).map((row) => ({ label: dayLabel(row.day), count: row.count }));
  const given = daily.filter((row): row is { label: string; count: number } => row.count !== null);
  const hidden = daily.length - given.length;
  const busiest = given.reduce((best, row) => (row.count > best.count ? row : best), {
    label: '',
    count: 0,
  });
  return (
    <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
      {busiest.count > 0 ? (
        <LineChart
          title="Günlük tıklama"
          description={[
            `En çok ${busiest.label}: ${busiest.count.toLocaleString('tr-TR')}`,
            ...(hidden ? [`${hidden} gün gösterilmiyor`] : []),
          ].join(' · ')}
          data={daily}
        />
      ) : (
        <NotGiven title="Günlük tıklama" smallGroup={links.smallGroup} />
      )}
      {links.sources?.length ? (
        <HorizontalBars
          title={BY_CHANNEL}
          total={links.total}
          data={links.sources.map((row) => ({
            label: sourceLabel(row.source),
            count: row.count,
          }))}
          empty="Kanal yok"
        />
      ) : (
        <NotGiven title={BY_CHANNEL} smallGroup={links.smallGroup} />
      )}
    </div>
  );
}

function NotGiven({ title, smallGroup }: { title: string; smallGroup: boolean }) {
  return (
    <div className={TEXT_SECONDARY}>
      <p className="text-subtle-foreground font-medium">{title}</p>
      <p className="text-secondary-foreground mt-1">{withheldClicks(smallGroup)}</p>
    </div>
  );
}
