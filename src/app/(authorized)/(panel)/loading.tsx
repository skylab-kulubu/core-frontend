import { PageSkeleton } from '@/components/chrome/PageSkeleton';

/**
 * Shown at once on a move to another page, while its server part answers. It belongs to the panel's
 * own pages: under it an answer has started, and so is a 200, before the page can say `notFound()`,
 * which an address without a page must (`[...missing]`).
 */
export default function Loading() {
  return <PageSkeleton />;
}
