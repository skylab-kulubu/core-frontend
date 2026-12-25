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

/**
 * The people an answer names, by id (core's `people`): the name core holds of them now,
 * "Silinmiş kullanıcı" for an erased account; one core has no row of is left out.
 */
export type NewsPeople = Record<string, { displayName: string }>;

export type NewsCover = { mediaId: string; alt: string; focus?: string };
export type NewsGalleryImage = { mediaId: string; alt?: string; caption?: string };
export type NewsAttachment = { mediaId: string; label: string };
export type NewsLink = { url: string; label: string };
export type NewsCta = { href: string; label: string };
export type NewsSeo = { metaTitle?: string; metaDescription?: string; ogImageMediaId?: string };

/**
 * Who a News's e-mail goes to: everyone registered, the Teams named with those below them, or
 * the members of the membership year `seasonId` names (newer core only).
 */
export type NewsEmailAudience = {
  all?: boolean;
  teamIds?: string[] | null;
  yearMembers?: boolean | null;
  seasonId?: string | null;
};

/** A membership year whose members may be mailed: "2026–2027". */
export type NewsEmailYear = { seasonId: string; label: string };

/** The whole text in the mail, or its summary with a link to the site. */
export type NewsEmailFormat = 'full' | 'summary';

/** A version's request to be e-mailed as it is published (core docs/news-workflow.md "E-mail"). */
export type NewsEmail = {
  requested: boolean;
  /** Empty in a member's request: the Leader chooses as they pass it on. */
  audience?: NewsEmailAudience | null;
  format?: NewsEmailFormat;
  /** Left out: the News's own title and summary. */
  subject?: string;
  preheader?: string;
  /** The writer's statement that the mail promotes nothing; core takes no submission without it. */
  commercialContentAbsent?: boolean;
};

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
  /** An older core leaves it out. */
  email?: NewsEmail | null;
};

/** Where a site's answer to a version stands (core docs/news-workflow.md "Another Team's site"). */
export type NewsSurfaceRequestState = 'waiting' | 'accepted' | 'declined' | 'dropped' | 'removed';

/** Another Team's site a version asks for, and its Leaders' answer. */
export type NewsSurfaceRequest = {
  surface: string;
  state: NewsSurfaceRequestState;
  askedAt: string;
  teamId?: string;
  decidedBy?: string;
  decidedAt?: string;
  note?: string;
};

/**
 * What YK's approval would do now with one of the version's surfaces. `not_needed` is the owner
 * Team's own site or everyone's surface, `not_asked` another Team's nobody asked.
 */
export type NewsSurfaceOutcome = {
  surface: string;
  answer: NewsSurfaceRequestState | 'not_needed' | 'not_asked';
  /** An approval now leaves the surface out. */
  drops: boolean;
  /** The caller may accept or decline for the site now; for YK also where none is needed. */
  canAnswer: boolean;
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
  leaderReviewedBy?: string;
  leaderReviewedAt?: string;
  decidedBy?: string;
  decidedAt?: string;
  decisionNote?: string;
  selfApproved?: boolean;
  /** How the version may go out: YK's approval, or a narrowing of the live one; none before. */
  approval?: 'approved' | 'restricted';
  /** YK's terms (core `Version.Terms`): what readers get, in place of what the version asked. */
  approvedSurfaces?: string[];
  approvedPublishAt?: string;
  approvedFeaturedUntil?: string;
  /** A member's request as the Leader passed it on, with the audience they chose. */
  leaderEmail?: NewsEmail | null;
  /** The e-mail as YK approved it; none when taken off. */
  approvedEmail?: NewsEmail | null;
  publishedAt?: string;
  /** The scheduler ended its featuring. */
  featuredEndedAt?: string;
  /** The other Teams' sites it asks for: on the waiting version alone; newer core only. */
  surfaceRequests?: NewsSurfaceRequest[];
  /** One for each surface, in order: only while the version waits for YK, from a newer core. */
  surfaceOutcomes?: NewsSurfaceOutcome[];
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
    | 'unarchive'
    | 'removeMedia'
    /** In the GET alone; newer core only. */
    | 'withdrawEmail',
    boolean
  >
>;

/** Something a write took out of what was sent (core `news.Warning`). */
export type NewsWarning = { code: string; field?: string; count?: number; detail?: string };

/**
 * One e-mail of a News. `waiting` without `createdAt`: approved for later, it goes with its
 * version; with it: published, the sites do not have it yet. `pending`: to be handed to SkyNotify.
 */
export type NewsEmailSend = {
  versionNumber: number;
  state: 'waiting' | 'pending' | 'sent' | 'failed' | 'cancelled';
  /**
   * A `pending` one on its way right now, or whose last try got no answer: it cannot be taken
   * back (newer core only).
   */
  sending?: boolean;
  audience: NewsEmailAudience;
  subject?: string;
  format: NewsEmailFormat;
  sentFormat?: NewsEmailFormat;
  /** The send in SkyNotify. */
  taskId?: string;
  code?: string;
  /** Cancelled or failed, though a try got no answer: it may have gone. */
  maybeSent?: boolean;
  counts?: {
    members: number;
    followers: number;
    total: number;
    alreadyReceived: number;
    queued: number;
    failed: number;
  };
  /** How the sending went since, as core last read it from SkyNotify. */
  delivery?: {
    status: string;
    waiting: number;
    sent: number;
    failed: number;
    undelivered: number | null;
    /** Stopped in SkyNotify, which `status` alone does not tell; left out by an older core too. */
    stopped?: 'paused' | 'cancelled_partway' | 'cancelled_before_time';
    /** Who waits while it is paused, or was left out by the cancellation (0 too). */
    remaining?: number;
    checkedAt: string;
  };
  createdAt?: string;
  doneAt?: string;
};

/** GET /v1/news/{id}/email/count: who the mail would reach now. */
export type NewsEmailCount = {
  audience: NewsEmailAudience;
  /** The year of the year's members; left out for the others. */
  year?: NewsEmailYear;
  /**
   * `withoutAccount`: this year's members who opened no account yet; in `total`, not in
   * `members`. An older core leaves it out.
   */
  counts: { members: number; followers: number; withoutAccount?: number; total: number };
  /**
   * Those left out, each under one reason; `noAccount`: a year's member without an account, whom
   * an older core does not mail.
   */
  skipped?: Partial<Record<string, number>>;
  format: NewsEmailFormat;
  /** What goes: a summary goes as the whole text while the sites have no page to read on. */
  sentFormat: NewsEmailFormat;
  /** The News went, or is about to go, to this audience. */
  alreadySent: boolean;
};

/** POST /v1/news/{id}/email/test. */
export type NewsEmailTest = { sentTo: string; sentFormat: NewsEmailFormat };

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
  /** Who the record names (its author, who submitted, reviewed and decided): newer core only. */
  people?: NewsPeople;
  /**
   * Every Media any version links, with its roles (`cover`, `gallery`, `body`, `og`,
   * `attachment`): only for who may remove one (`can.removeMedia`).
   */
  media?: Array<{ mediaId: string; roles: string[] }>;
  /** The News's e-mails, the latest first: in the GET alone, no write answers them. */
  emailSends?: NewsEmailSend[];
  /** The Teams of every e-mail audience in the answer, by id: newer core only. */
  emailTeams?: Record<string, NewsTeamRef>;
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
  /** Where it stands with its readers (newer core; older core leaves it out). */
  publication?: NewsPublication;
  /** Since when its publication fails ("Yayın bekliyor"). */
  failingSince?: string;
  /** The version waiting for a decision, when one waits (newer core). */
  pending?: NewsPendingSummary;
};

/** A list row's waiting version: who sent it, when, and what it asks for. */
export type NewsPendingSummary = {
  id: string;
  number: number;
  state: NewsVersionState;
  title: string;
  /** The surfaces the version asks for. */
  surfaces: string[];
  emailRequested: boolean;
  changeNote: string;
  submittedBy?: string;
  submittedAt?: string;
  leaderReviewedBy?: string;
  leaderReviewedAt?: string;
};

export type NewsPage = {
  items: NewsSummary[];
  nextCursor: string | null;
  people?: NewsPeople;
};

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

/** GET /v1/news/surfaces: the whole register (config/news-surfaces.json), in its order. */
export type NewsSurfaceList = { items: NewsSurface[] };

/** A News the five-at-once featuring limit counts: featured now, or approved to be. */
export type NewsFeatured = {
  id: string;
  kind: NewsKind;
  title: string;
  featuredUntil: string;
  publication: 'live' | 'scheduled';
};

/** GET /v1/news/featured (YK, ADMIN, DK): `limit` is how many may be featured at once. */
export type NewsFeaturedList = { limit: number; items: NewsFeatured[] };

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

/** A version another Team's site is asked to show, as that site's Leaders see it. */
export type NewsSiteRequest = {
  newsId: string;
  versionId: string;
  versionNumber: number;
  kind: NewsKind;
  title: string;
  summary: string;
  /** Null for the club's. */
  ownerTeam: NewsTeamRef | null;
  site: NewsSurface;
  state: NewsSurfaceRequestState;
  askedAt: string;
  decidedBy?: string;
  decidedAt?: string;
  note?: string;
  /** The News is on the site now; this version would replace it. */
  onSite: boolean;
  /** The caller accepts and declines; DK only reads. */
  canAnswer: boolean;
};

/** GET /v1/news/surface-requests: the longest waiting first, at most 200. */
export type NewsSiteRequestList = { items: NewsSiteRequest[]; people?: NewsPeople };

/** A News on a Team's site, or approved to be. */
export type NewsSiteItem = {
  newsId: string;
  kind: NewsKind;
  title: string;
  slug?: string;
  ownerTeam: NewsTeamRef | null;
  live: boolean;
  publishedAt?: string;
  /** A version approved for later brings it there, or changes it there. */
  scheduledAt?: string;
  pinnedUntil?: string;
};

/** GET /v1/news/sites/{surface}. */
export type NewsSitePage = {
  site: NewsSurface;
  items: NewsSiteItem[];
  /** The site's pinned News, whatever page they are on. */
  pinned: {
    limit: number;
    items: Array<{ id: string; kind: NewsKind; title: string; slug: string; pinnedUntil: string }>;
  };
  canManage: boolean;
  nextCursor: string | null;
};

/** The capabilities' `news` field (core docs/news-workflow.md "Capabilities"). */
export type NewsCapabilities = {
  mode: 'off' | 'on';
  /** `surfaces`: the keys the Team's News targets without asking (newer core only). */
  writableTeams: Array<NewsTeamRef & { basis: 'leader' | 'member'; surfaces?: string[] }>;
  reviewTeams: NewsTeamRef[];
  canApprove: boolean;
  canManage: boolean;
  canReadAll: boolean;
  surfaces: NewsSurface[];
  /** The Teams' sites a News may ask for; an older core leaves it out. */
  requestableSurfaces?: NewsSurface[];
  /** The Teams' sites the person answers for: every one for YK, those they lead for a Leader. */
  sites?: NewsSurface[];
  /**
   * News e-mails (NEWS_MAIL); an older core leaves it out. `summary` false: a summary goes as
   * the whole text. `yearMembers`: the year whose members the person may mail; null for who may
   * not and while there is none, left out by an older core.
   */
  email?: { enabled: boolean; summary: boolean; yearMembers?: NewsEmailYear | null };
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
  /** The answer to the version's e-mail request: core refuses an approval without one. */
  email?: { approved: boolean };
  note?: string;
};

/** A narrowing of the live News (core `RestrictInput`): only takes away, so YK need not approve it. */
export type NewsRestrictBody = {
  /** The surfaces it stays on: a part of those it is on now. */
  surfaces?: string[];
  /** An earlier end (or one where there was none). */
  expiresAt?: string;
  endFeatured?: boolean;
  withdrawEmail?: boolean;
  note?: string;
};

/** A version in the history list (GET /v1/news/{id}/versions): no body. */
export type NewsVersionSummary = {
  id: string;
  number: number;
  state: NewsVersionState;
  approval?: 'approved' | 'restricted';
  title: string;
  changeNote: string;
  /** The surfaces it went out with (YK's terms), else those it asked for. */
  surfaces: string[];
  submittedBy?: string;
  submittedAt?: string;
  leaderReviewedBy?: string;
  leaderReviewedAt?: string;
  decidedBy?: string;
  decidedAt?: string;
  decisionNote?: string;
  selfApproved: boolean;
  publishedAt?: string;
  createdBy?: string;
  createdAt: string;
  updatedAt: string;
  restrictedFromVersionId?: string;
};

export type NewsVersionList = { items: NewsVersionSummary[]; people?: NewsPeople };

/** One field that differs between two versions (their terms). */
export type NewsFieldChange = { field: string; from: unknown; to: unknown };

/** GET /v1/news/{id}/diff: the fields that differ and how core would classify the change. */
export type NewsDiff = {
  from: number;
  to: number;
  changes: NewsFieldChange[];
  classification: { restrictive: string[]; expansive: string[] };
};

/** An audit row (GET /v1/news/{id}/events), oldest first. */
export type NewsEvent = {
  id: string;
  newsId: string;
  versionId?: string;
  versionNumber?: number;
  kind: string;
  occurredAt: string;
  actorId?: string;
  actorBasis?: string;
  source: string;
  surfaces?: string[];
  emailDecision?: string;
  selfApproved: boolean;
  note?: string;
  sync?: Record<string, unknown>;
};

export type NewsEventList = { items: NewsEvent[]; people?: NewsPeople };

/** One record the consistency check found different. */
export type NewsDifference = { kind: string; newsId?: string; slug: string };

/** The consistency check's report (GET/POST /v1/news/consistency-check): counts, ids, slugs. */
export type NewsConsistencyReport = {
  id: string;
  trigger: string;
  startedAt: string;
  finishedAt?: string;
  counts: Record<string, number>;
  differences: NewsDifference[];
  refreshed: number;
  reapplied: number;
  error?: string;
};

/** The audience as the count's query names it. */
function audienceQuery(audience: NewsEmailAudience): string {
  if (audience.all) return '&all=true';
  if (audience.yearMembers) {
    return `&yearMembers=true&seasonId=${encodeURIComponent(audience.seasonId ?? '')}`;
  }
  return `&teams=${(audience.teamIds ?? []).map(encodeURIComponent).join(',')}`;
}

const base = (id: string) => `/v1/news/${encodeURIComponent(id)}`;
const requestOf = (id: string, surface: string) =>
  `${base(id)}/surface-requests/${encodeURIComponent(surface)}`;
const onSurface = (id: string, surface: string) =>
  `${base(id)}/surfaces/${encodeURIComponent(surface)}`;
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
  /** `audience`: who a member's e-mail request goes to, the Leader's choice. */
  forward: (id: string, versionId: string, note?: string, audience?: NewsEmailAudience) =>
    post<NewsView>(`${base(id)}/review/forward`, {
      versionId,
      ...(note ? { note } : {}),
      ...(audience ? { email: { audience } } : {}),
    }),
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
  /** Narrows the live News at once (no approval): fewer surfaces, an earlier end, no featuring. */
  restrict: (id: string, body: NewsRestrictBody) => post<NewsView>(`${base(id)}/restrict`, body),
  archive: (id: string, note?: string) =>
    post<NewsView>(`${base(id)}/archive`, note ? { note } : {}),
  unarchive: (id: string, note?: string) =>
    post<NewsView>(`${base(id)}/unarchive`, note ? { note } : {}),
  /** Who the version's e-mail would reach, or an e-mail to `audience`. */
  emailCount: (id: string, version: 'latest' | 'pending', audience?: NewsEmailAudience) =>
    coreFetch<NewsEmailCount>(
      `${base(id)}/email/count?version=${version}${audience ? audienceQuery(audience) : ''}`,
      { cache: 'no-store' },
    ),
  /** Mails the version to the person's own Primary address; three a minute. */
  emailTest: (id: string, version: 'latest' | 'pending') =>
    post<NewsEmailTest>(`${base(id)}/email/test?version=${version}`, undefined),
  versions: (id: string) =>
    coreFetch<NewsVersionList>(`${base(id)}/versions`, { cache: 'no-store' }),
  diff: (id: string, from: number, to: number) =>
    coreFetch<NewsDiff>(`${base(id)}/diff?from=${from}&to=${to}`, { cache: 'no-store' }),
  events: (id: string) => coreFetch<NewsEventList>(`${base(id)}/events`, { cache: 'no-store' }),
  /** A new draft from an old version (over the one there is); it goes to approval again. */
  restoreVersion: (id: string, number: number, revision: number) =>
    post<NewsView>(`${base(id)}/versions/${number}/restore`, {}, revision),
  /**
   * "Görseli kaldır" (YK, ADMIN): takes the image off every version and the sites at once, without
   * approval; core deletes it within 7 days and it never comes back to this record.
   */
  removeMedia: (id: string, mediaId: string, note?: string) =>
    post<NewsView>(`${base(id)}/media/${mediaId}/remove`, note ? { note } : {}),
  /** The records the five-at-once featuring limit counts (YK, ADMIN, DK). */
  featured: () => coreFetch<NewsFeaturedList>('/v1/news/featured', { cache: 'no-store' }),
  /** Every surface by key and name, those the person may not target included. */
  surfaces: () => coreFetch<NewsSurfaceList>('/v1/news/surfaces'),
  /** What the person's sites are asked while the versions wait for YK, answered ones too. */
  siteRequests: () =>
    coreFetch<NewsSiteRequestList>('/v1/news/surface-requests', { cache: 'no-store' }),
  /** The version asked, for the site's Leaders: they may not read the News itself. */
  siteRequestPreview: (id: string, surface: string) =>
    coreFetch<NewsPreview>(`${requestOf(id, surface)}/preview`, { cache: 'no-store' }),
  acceptForSite: (id: string, surface: string, versionId: string) =>
    post<NewsSiteRequest>(`${requestOf(id, surface)}/accept`, { versionId }),
  declineForSite: (id: string, surface: string, versionId: string, note: string) =>
    post<NewsSiteRequest>(`${requestOf(id, surface)}/decline`, { versionId, note }),
  /** The News on a Team's site and those approved to be, the latest change first. */
  siteNews: (surface: string, cursor?: string) =>
    coreFetch<NewsSitePage>(
      `/v1/news/sites/${encodeURIComponent(surface)}?limit=100${
        cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''
      }`,
      { cache: 'no-store' },
    ),
  /** Off that one site at once, without approval; the News stays where else it is. */
  removeFromSite: (id: string, surface: string, note?: string) =>
    post<void>(`${onSurface(id, surface)}/remove`, note ? { note } : {}),
  /** Keeps it at the top of the site until then, or moves the end. */
  pinOnSite: (id: string, surface: string, until: string) =>
    coreFetch<void>(`${onSurface(id, surface)}/pin`, {
      method: 'PUT',
      body: JSON.stringify({ until }),
    }),
  unpinOnSite: (id: string, surface: string) =>
    coreFetch<void>(`${onSurface(id, surface)}/pin`, { method: 'DELETE' }),
  /** The latest consistency check's report (YK, DK). */
  consistencyReport: () =>
    coreFetch<NewsConsistencyReport>('/v1/news/consistency-check', { cache: 'no-store' }),
  /** Runs the check now (news:manage); with `reapply`, core's state is written over every difference. */
  runConsistencyCheck: (reapply = false) =>
    post<NewsConsistencyReport>('/v1/news/consistency-check', reapply ? { reapply: true } : {}),
};
