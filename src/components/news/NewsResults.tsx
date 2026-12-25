'use client';

import { Skeleton, StatCard } from '@skylab-kulubu/skylcn-ui';
import type { ReactNode } from 'react';
import { ObjectCard } from '@/components/chrome/object-page/ObjectPage';
import { EmptyState } from '@/components/chrome/PageState';
import { HorizontalBars, LineChart } from '@/components/chrome/PanelChart';
import type { RecordMeasures } from '@/components/news/use-news-measures';
import type { NewsEmailMeasure, NewsLinkMeasure } from '@/lib/api/news-measures';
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

/** Words in a card where its number would be. */
export function InPlace({ children }: { children: ReactNode }) {
  return (
    <span className={`text-secondary-foreground block font-normal ${TEXT_SECONDARY}`}>
      {children}
    </span>
  );
}

/** "Sonuçlar": what came of a published News, in counts; no person is shown or named. */
export function NewsResults({ results }: { results: RecordMeasures & { retry: () => void } }) {
  if (results.status === 'failed') {
    return <EmptyState kind="failed" title="Sonuçlar yüklenemedi" onRetry={results.retry} />;
  }
  if (results.status === 'none') return <EmptyState kind="first-use" title="Henüz sonuç yok" />;
  if (results.status !== 'ready') {
    return (
      <div role="status" aria-label="Yükleniyor" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-20 rounded-lg" />
        ))}
      </div>
    );
  }
  const { email, links } = results.measures;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {email ? <EmailCards email={email} /> : null}
        {links ? (
          <StatCard
            label="Kısa bağlantı tıklaması"
            value={links.total}
            hint={`QR: ${links.scans?.toLocaleString('tr-TR') ?? withheldClicks(links.smallGroup)}`}
          />
        ) : null}
      </div>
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
      {links && links.total > 0 ? <LinkCharts links={links} /> : null}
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

/** The short link's clicks by day and by channel; one that is not given says so, with no chart. */
function LinkCharts({ links }: { links: NewsLinkMeasure }) {
  const daily = (links.daily ?? []).map((row) => ({ label: dayLabel(row.day), count: row.count }));
  const given = daily.filter((row): row is { label: string; count: number } => row.count !== null);
  const hidden = daily.length - given.length;
  const busiest = given.reduce((best, row) => (row.count > best.count ? row : best), {
    label: '',
    count: 0,
  });
  return (
    <ObjectCard title="Kısa bağlantı">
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
            title="Kanal"
            data={links.sources.map((row) => ({
              label: sourceLabel(row.source),
              count: row.count,
            }))}
            empty="Kanal yok"
          />
        ) : (
          <NotGiven title="Kanal" smallGroup={links.smallGroup} />
        )}
      </div>
    </ObjectCard>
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
