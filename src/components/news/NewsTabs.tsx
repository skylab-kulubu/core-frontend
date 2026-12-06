'use client';

import { TabsNav } from '@skylab-kulubu/skylcn-ui';
import { useCapabilities } from '@/lib/capabilities-context';
import { NEWS_AREA_TITLE, newsCapabilities, newsTabsFor, type NewsTabHref } from '@/lib/news-ui';

/**
 * Haberler · Duyurular, then Onay bekleyenler and Yayın durumu for those who decide or read
 * them: the area's pages as the tabs of one page, under its title.
 */
export function NewsTabs({ active }: { active: NewsTabHref }) {
  const news = newsCapabilities(useCapabilities());
  return <TabsNav aria-label={NEWS_AREA_TITLE} items={newsTabsFor(news)} activeHref={active} />;
}
