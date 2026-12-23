import { coreFetch } from './core';

export type ReviewScope = 'team_member' | 'role_group' | 'app_assignment' | 'admin';
export type ReviewStatus = 'opening' | 'open' | 'closing' | 'closed';
export type ReviewDecision = 'keep' | 'remove';
export type ReviewOutcome =
  | 'removed'
  | 'gone'
  | 'skipped_reviewer_lost_right'
  | 'skipped_now_management'
  | 'skipped_added_again'
  | 'skipped_last_admin'
  | 'failed';

/** Each item is in exactly one of them; the reader's own is always undecided. */
export type ReviewCounts = {
  keep: number;
  /** Remove answers not carried out: not yet, or never in a trial. */
  remove: number;
  undecided: number;
  /** Ended by themselves; `removed` are the ones the review ended. */
  gone: number;
  removed: number;
  skipped: number;
  failed: number;
};

/** A Team, a permission package, ADMIN or an app whose access is reviewed. */
export type ReviewTarget = ReviewCounts & {
  scope: ReviewScope;
  groupId?: string;
  groupPath?: string;
  clientId?: string;
  appName?: string;
  /** Undecided items the reader may answer; not in a summary. */
  pending?: number;
  /** In a summary: unanswered items were left in the review before too. */
  undecidedTwice?: boolean;
};

export type AccessReview = {
  id: string;
  /** `yearly` is core's own, before the season ends. */
  kind: 'yearly' | 'manual';
  status: ReviewStatus;
  scopes: ReviewScope[];
  /** A trial: its answers take nobody out. */
  dryRun: boolean;
  opensAt: string;
  /** The end of its last day in Istanbul. */
  closesAt: string;
  /** Null while it is opening, and on a closed one that never opened. */
  openedAt: string | null;
  closedAt: string | null;
  counts: ReviewCounts;
  pending: number;
  /** What the reader sees; empty once the items are deleted, 30 days after the close. */
  targets: ReviewTarget[];
  /** The apps left out: Keycloak has no client of them. Empty for whoever reads no app's items. */
  missingApps: { clientId: string; appName?: string }[];
  /** What stays once the items are deleted, for a reader of Groups; null before. */
  summary: { targets: ReviewTarget[] } | null;
};

export type ReviewItem = {
  id: string;
  scope: ReviewScope;
  groupId?: string;
  groupPath?: string;
  clientId?: string;
  appName?: string;
  role?: string;
  userId: string;
  /** Empty for an account core may no longer show. */
  firstName: string;
  lastName: string;
  /** Masked: a***@example.com. */
  email: string;
  ytuLinked: boolean;
  /** The last add core recorded, or null. */
  since: string | null;
  /** Null while nobody answered, and always on the reader's own item. */
  decision: ReviewDecision | null;
  decidedBy: { id: string; name: string } | null;
  decidedAt: string | null;
  canDecide: boolean;
  /** The reader's own: someone else answers it. */
  self: boolean;
  /** The membership or the role ended, by itself or by the review. */
  gone: boolean;
  /** What became of a remove answer; null before it was carried out. */
  outcome: ReviewOutcome | null;
};

export type ReviewItemFilter = {
  scope?: ReviewScope;
  groupId?: string;
  state?: 'undecided' | 'decided' | 'gone';
};

export type ReviewApplyReceipt = {
  removed: number;
  gone: number;
  notApplied: { itemId: string; outcome: ReviewOutcome }[];
  /** How many the request did not come to: send it again. */
  remaining: number;
};

const BASE = '/v1/access-reviews';
const one = (id: string) => `${BASE}/${encodeURIComponent(id)}`;

/** Others answer at the same time: what is shown is read from core each time. */
const live: RequestInit = { cache: 'no-store' };

/** The most core answers in one page of items. */
const PAGE = 200;

/** The most answers core takes in one request. */
export const DECISIONS_AT_ONCE = 200;

/**
 * core serves these only while its access reviews are on (404 otherwise). A reader of Groups sees
 * every Team, package and app; a Leader the Teams whose members they may change.
 */
export const accessReviewsApi = {
  /** Newest first. */
  list: () => coreFetch<AccessReview[]>(BASE, live),
  /** Every item the filter names, page after page. */
  async items(id: string, filter: ReviewItemFilter): Promise<ReviewItem[]> {
    const all: ReviewItem[] = [];
    let cursor: string | null = null;
    do {
      const query = new URLSearchParams({ limit: String(PAGE) });
      for (const [key, value] of Object.entries(filter)) if (value) query.set(key, value);
      if (cursor) query.set('cursor', cursor);
      const page: { items: ReviewItem[] | null; nextCursor: string | null } = await coreFetch(
        `${one(id)}/items?${query}`,
        live,
      );
      all.push(...(page.items ?? []));
      cursor = page.nextCursor;
    } while (cursor);
    return all;
  },
  /** At most DECISIONS_AT_ONCE, all or none; `gone` are the ones that ended meanwhile. */
  decide: (id: string, decisions: { itemId: string; decision: ReviewDecision }[]) =>
    coreFetch<{ saved: number; gone: string[]; decidedAt: string }>(`${one(id)}/decisions`, {
      method: 'PUT',
      body: JSON.stringify({ decisions }),
    }),
  /** Carries out the reader's own remove answers now, some at a time. */
  apply: (id: string) => coreFetch<ReviewApplyReceipt>(`${one(id)}/apply`, { method: 'POST' }),
  /** Days, YYYY-MM-DD, both counted. */
  start: (body: { opensAt: string; closesAt: string; scopes: ReviewScope[] }) =>
    coreFetch<AccessReview>(BASE, { method: 'POST', body: JSON.stringify(body) }),
  close: (id: string) => coreFetch<AccessReview>(`${one(id)}/close`, { method: 'POST' }),
};
