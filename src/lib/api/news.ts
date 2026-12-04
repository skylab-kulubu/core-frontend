import { coreFetch } from './core';

/** A News's kind (ADR-0067): set when it is created, never changed. */
export type NewsKind = 'haber' | 'duyuru';

/** A version's state (core docs/news-workflow.md "Records"). */
export type NewsVersionState =
  | 'draft'
  | 'leader_review'
  | 'in_review'
  | 'approved'
  | 'live'
  | 'superseded'
  | 'returned'
  | 'rejected'
  | 'dropped'
  | 'withdrawn';

/** A News's state in an answer: its latest version's, or `trashed`. */
export type NewsState = NewsVersionState | 'trashed';

/** Where a News stands with its readers. */
export type NewsPublication =
  | 'none'
  | 'scheduled'
  | 'live'
  | 'expired'
  | 'unpublished'
  | 'archived';

export type NewsTeamRef = {
  id: string;
  code: string;
  path: string;
  displayName?: { tr?: string; en?: string };
};

export type NewsCover = { mediaId: string; alt: string; focus?: string };
export type NewsGalleryImage = { mediaId: string; alt?: string; caption?: string };
export type NewsAttachment = { mediaId: string; label: string };
export type NewsLink = { url: string; label: string };
export type NewsCta = { href: string; label: string };
export type NewsSeo = { metaTitle?: string; metaDescription?: string; ogImageMediaId?: string };

/** What a version says: every field a person writes (core `news.Content`). */
export type NewsContent = {
  title: string;
  summary: string;
  body: string;
  /** The `news_image` Media the body shows; core keeps those the cleaned body still shows. */
  bodyImages: string[] | null;
  cover: NewsCover | null;
  gallery: NewsGalleryImage[] | null;
  attachments: NewsAttachment[] | null;
  links: NewsLink[] | null;
  cta: NewsCta | null;
  eventId: string | null;
  seasonId: string | null;
  formUrl: string | null;
  relatedTeamIds: string[] | null;
  tags: string[] | null;
  surfaces: string[] | null;
  publishAt: string | null;
  expiresAt: string | null;
  featuredUntil: string | null;
  seo: NewsSeo | null;
  credits: string;
  changeNote: string;
};

export type NewsVersion = NewsContent & {
  id: string;
  newsId: string;
  number: number;
  state: NewsVersionState;
  createdBy?: string;
  createdAt: string;
  updatedAt: string;
  submittedBy?: string;
  submittedAt?: string;
  leaderReviewedAt?: string;
  decidedAt?: string;
  decisionNote?: string;
  selfApproved?: boolean;
  /** How the version may go out: YK's approval, or a narrowing of the live one; none before. */
  approval?: 'approved' | 'restricted';
  /** YK's terms (core `Version.Terms`): what readers get, in place of what the version asked. */
  approvedSurfaces?: string[];
  approvedPublishAt?: string;
  approvedFeaturedUntil?: string;
  publishedAt?: string;
  /** The scheduler ended its featuring. */
  featuredEndedAt?: string;
};

/** What core's `can` says the caller may do with the News now: a hint for the buttons. */
export type NewsCan = Partial<
  Record<
    | 'read'
    | 'write'
    | 'trash'
    | 'leaderReview'
    | 'approve'
    | 'manage'
    | 'submit'
    | 'withdraw'
    | 'forward'
    | 'decide'
    | 'restrict'
    | 'unpublish'
    | 'archive'
    | 'unarchive',
    boolean
  >
>;

/** Something a write took out of what was sent (core `news.Warning`). */
export type NewsWarning = { code: string; field?: string; count?: number; detail?: string };

/** GET /v1/news/{id} and every write's answer. */
export type NewsView = {
  id: string;
  kind: NewsKind;
  ownerTeamId: string | null;
  ownerTeam: NewsTeamRef | null;
  slug: string | null;
  source: string;
  createdBy?: string;
  createdAt: string;
  updatedAt: string;
  /** The entity tag: `If-Match: "<revision>"`. */
  revision: number;
  draft: NewsVersion | null;
  pending: NewsVersion | null;
  live: NewsVersion | null;
  inscribed?: { state: 'none' | 'live' | 'archived'; failingSince?: string };
  unpublishedAt?: string;
  archivedAt?: string;
  trashedAt?: string;
  expiredAt?: string;
  state: NewsState;
  pendingState?: NewsVersionState;
  publication: NewsPublication;
  can: NewsCan;
  lastDecided?: NewsVersion;
  warnings?: NewsWarning[];
};

/** A News in a list (core `news.Summary`). */
export type NewsSummary = {
  id: string;
  kind: NewsKind;
  ownerTeamId: string | null;
  ownerTeam: NewsTeamRef | null;
  slug: string | null;
  state: NewsState;
  pendingState?: NewsVersionState;
  title: string;
  surfaces: string[];
  publishAt: string | null;
  createdBy?: string;
  createdAt: string;
  updatedAt: string;
  revision: number;
  /** It has a live version (it may have expired or been taken off since). */
  live: boolean;
  can: NewsCan;
};

export type NewsPage = { items: NewsSummary[]; nextCursor: string | null };

/** `mine` (the caller's own), `team` (the Teams they lead), `review`, `queue`, `all`. */
export type NewsListView = 'mine' | 'team' | 'review' | 'queue' | 'all';

export type NewsListParams = {
  view?: NewsListView;
  kind?: NewsKind;
  state?: NewsState;
  limit?: number;
  cursor?: string;
};

/** A surface as core names it. */
export type NewsSurface = { key: string; name: string; url?: string };

/** GET /v1/news/{id}/preview: the version as its readers would get it. */
export type NewsPreview = {
  newsId: string;
  versionNumber: number;
  kind: NewsKind;
  slug: string;
  slugFixed: boolean;
  title: string;
  summary: string;
  body: string;
  cover: NewsCover | null;
  gallery: NewsGalleryImage[] | null;
  attachments: NewsAttachment[] | null;
  links: NewsLink[] | null;
  cta: NewsCta | null;
  tags: string[] | null;
  author: string;
  ownerTeam: string;
  ownerTeamName: string;
  relatedTeams: string[];
  eventId: string | null;
  seasonId: string | null;
  seasonName?: string;
  formUrl: string | null;
  surfaces: NewsSurface[];
  canonicalUrl: string;
  publishAt: string | null;
  expiresAt: string | null;
  featuredUntil: string | null;
  credits: string;
};

/** The capabilities' `news` field (core docs/news-workflow.md "Capabilities"). */
export type NewsCapabilities = {
  mode: 'off' | 'on';
  writableTeams: Array<NewsTeamRef & { basis: 'leader' | 'member' }>;
  reviewTeams: NewsTeamRef[];
  canApprove: boolean;
  canManage: boolean;
  canReadAll: boolean;
  surfaces: NewsSurface[];
};

/** The fields a draft write takes: a JSON merge patch over them (RFC 7396). */
export type NewsDraftPatch = Partial<{ [K in keyof NewsContent]: NewsContent[K] | null }>;

export type NewsCreateBody = Partial<NewsContent> & {
  kind: NewsKind;
  ownerTeamId?: string | null;
  title: string;
};

/** YK's approval: the version it decides and, left out, the terms as written. */
export type NewsApproveBody = {
  versionId: string;
  surfaces?: string[];
  publishAt?: string | null;
  featuredUntil?: string | null;
  note?: string;
};

const base = (id: string) => `/v1/news/${encodeURIComponent(id)}`;
/** The revision a write names: core's strong entity tag. */
const ifMatch = (revision: number) => ({ 'If-Match': `"${revision}"` });

function post<T>(path: string, body: unknown, revision?: number): Promise<T> {
  return coreFetch<T>(path, {
    method: 'POST',
    body: JSON.stringify(body ?? {}),
    ...(revision === undefined ? {} : { headers: ifMatch(revision) }),
  });
}

export const newsApi = {
  list: (params: NewsListParams = {}) => {
    const query = new URLSearchParams();
    if (params.view) query.set('view', params.view);
    if (params.kind) query.set('kind', params.kind);
    if (params.state) query.set('state', params.state);
    if (params.limit) query.set('limit', String(params.limit));
    if (params.cursor) query.set('cursor', params.cursor);
    const q = query.toString();
    return coreFetch<NewsPage>(`/v1/news${q ? `?${q}` : ''}`, { cache: 'no-store' });
  },
  get: (id: string) => coreFetch<NewsView>(base(id), { cache: 'no-store' }),
  create: (body: NewsCreateBody) => post<NewsView>('/v1/news', body),
  /**
   * Autosave: a JSON merge patch over the one draft (core takes it as application/json too),
   * naming the revision it was read at.
   */
  patchDraft: (id: string, revision: number, patch: NewsDraftPatch) =>
    coreFetch<NewsView>(`${base(id)}/draft`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
      headers: ifMatch(revision),
    }),
  preview: (id: string, version: 'latest' | 'draft' | 'pending' | 'live' = 'latest') =>
    coreFetch<NewsPreview>(`${base(id)}/preview?version=${version}`, { cache: 'no-store' }),
  submit: (id: string, revision: number, note?: string) =>
    post<NewsView>(`${base(id)}/submit`, note ? { note } : {}, revision),
  withdraw: (id: string, note?: string) =>
    post<NewsView>(`${base(id)}/withdraw`, note ? { note } : {}),
  forward: (id: string, versionId: string, note?: string) =>
    post<NewsView>(`${base(id)}/review/forward`, { versionId, ...(note ? { note } : {}) }),
  leaderReturn: (id: string, versionId: string, note: string) =>
    post<NewsView>(`${base(id)}/review/return`, { versionId, note }),
  leaderReject: (id: string, versionId: string, note: string) =>
    post<NewsView>(`${base(id)}/review/reject`, { versionId, note }),
  approve: (id: string, body: NewsApproveBody) => post<NewsView>(`${base(id)}/approve`, body),
  return: (id: string, versionId: string, note: string) =>
    post<NewsView>(`${base(id)}/return`, { versionId, note }),
  reject: (id: string, versionId: string, note: string) =>
    post<NewsView>(`${base(id)}/reject`, { versionId, note }),
  unpublish: (id: string, note?: string) =>
    post<NewsView>(`${base(id)}/unpublish`, note ? { note } : {}),
  trash: (id: string, revision: number) => post<NewsView>(`${base(id)}/trash`, {}, revision),
};
