'use client';

import { TabsNav } from '@skylab-kulubu/skylcn-ui';
import { useYearTab } from '@/components/news/use-news-summary';
import { useCapabilities } from '@/lib/capabilities-context';
import {
  NEWS_AREA_TITLE,
  NEWS_YEAR_HREF,
  newsCapabilities,
  newsTabsFor,
  readsYear,
  type NewsTabHref,
} from '@/lib/news-ui';

/**
 * Haberler · Duyurular, then Onay bekleyenler, Yayın durumu and Sonuçlar for those who decide
 * or read them: the area's pages as the tabs of one page, under its title.
 */
export function NewsTabs({ active }: { active: NewsTabHref }) {
  const news = newsCapabilities(useCapabilities());
  const onYear = active === NEWS_YEAR_HREF;
  const year = useYearTab(readsYear(news) && !onYear) || onYear;
  return (
    <TabsNav aria-label={NEWS_AREA_TITLE} items={newsTabsFor(news, year)} activeHref={active} />
  );
}
