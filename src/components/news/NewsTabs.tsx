'use client';

import { TabsNav } from '@skylab-kulubu/skylcn-ui';
import { NEWS_AREA_TITLE, NEWS_TABS, type NewsTabHref } from '@/lib/news-ui';

/** Haberler · Duyurular: the two kinds as the tabs of one page, under its title. */
export function NewsTabs({ active }: { active: NewsTabHref }) {
  return (
    <TabsNav
      aria-label={NEWS_AREA_TITLE}
      items={NEWS_TABS.map(({ href, label }) => ({ href, label }))}
      activeHref={active}
    />
  );
}
