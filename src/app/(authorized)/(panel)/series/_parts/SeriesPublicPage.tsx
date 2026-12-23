import { cn } from '@skylab-kulubu/skylcn-ui';
import { PublicPage } from '@/components/scheduling/CompetitionVisibility';
import type { Series } from '@/lib/api/series';
import { publicSeriesHref } from '@/lib/competition-table';
import { TEXT_SECONDARY } from '@/lib/ui/type-scale';

/**
 * Where the Series is on the club's site, or why it is not there: core shows one there once it is
 * `public` and while it is not archived, and an archived one is not read here at all
 * (docs/public-competitions.md "Series"). Nothing over a core that does not say which.
 */
export function SeriesPublicPage({ series }: { series: Series }) {
  if (!series.slug || typeof series.public !== 'boolean') return null;
  const href = publicSeriesHref(series.slug);
  return (
    <section aria-label="Sitedeki sayfa" className="mb-4 space-y-2">
      <p className={cn('text-secondary-foreground break-words', TEXT_SECONDARY)}>
        {series.public ? href : 'Sitede görünmüyor: "Herkese açık" kapalı.'}
      </p>
      {series.public ? <PublicPage href={href} /> : null}
    </section>
  );
}
