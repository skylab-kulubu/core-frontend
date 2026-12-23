import { cn } from '@skylab-kulubu/skylcn-ui';
import { PublicPage } from '@/components/scheduling/CompetitionVisibility';
import type { Series } from '@/lib/api/series';
import { publicSeriesHref } from '@/lib/competition-table';
import { TEXT_SECONDARY } from '@/lib/ui/type-scale';

const NOT_SHOWN = new Map([
  ['not_public', 'Sitede görünmüyor: "Herkese açık" kapalı.'],
  ['public_pages_off', 'Sitede henüz görünmüyor: yarışma sayfaları kapalı.'],
  ['archived', 'Sitede görünmüyor: seri arşivde.'],
]);

/** An older core says only whether the Series is `public`; one before that, nothing. */
function pageOf({ public: open, publicPage }: Series): Series['publicPage'] {
  if (publicPage) return publicPage;
  if (typeof open !== 'boolean') return undefined;
  return open
    ? { audience: 'everyone', reason: null }
    : { audience: 'nobody', reason: 'not_public' };
}

/**
 * Where the Series is on the club's site, or why it is not there (core docs/competitions.md
 * "Series", `publicPage`). The address is given only while it opens for everyone.
 */
export function SeriesPublicPage({ series }: { series: Series }) {
  const page = pageOf(series);
  if (!series.slug || !page) return null;
  const href = page.audience === 'everyone' ? publicSeriesHref(series.slug) : null;
  return (
    <section aria-label="Sitedeki sayfa" className="mb-4 space-y-2">
      <p className={cn('text-secondary-foreground break-words', TEXT_SECONDARY)}>
        {href ?? NOT_SHOWN.get(page.reason ?? '') ?? 'Sitede görünmüyor.'}
      </p>
      {href ? <PublicPage href={href} /> : null}
    </section>
  );
}
