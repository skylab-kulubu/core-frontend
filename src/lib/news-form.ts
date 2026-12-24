import type {
  NewsApproveBody,
  NewsRestrictBody,
  NewsAttachment,
  NewsContent,
  NewsCover,
  NewsDraftPatch,
  NewsGalleryImage,
  NewsKind,
  NewsLink,
  NewsVersion,
} from '@/lib/api/news';
import { toDatetimeLocal, toRfc3339 } from '@/lib/datetime-local';
import type { NewsEmailPayload } from '@/lib/news-email';

/** core's limits (core `news` model.go), for the counters and the lists' caps. */
export const NEWS_LIMITS = {
  title: 120,
  summary: 280,
  alt: 250,
  caption: 300,
  label: 80,
  ctaLabel: 40,
  gallery: 40,
  attachments: 10,
  links: 10,
  tags: 8,
  relatedTeams: 10,
  metaTitle: 60,
  metaDescription: 160,
  credits: 200,
  changeNote: 500,
} as const;

/**
 * What the editor holds while someone writes: core's version fields, the times as the date
 * fields show them (YYYY-MM-DDTHH:mm, local), the optional ones as empty strings.
 */
export type NewsForm = {
  title: string;
  summary: string;
  /** The body as Tiptap HTML. */
  body: string;
  /** The body's images core knows of (ids), each one's address to tell whether it is still shown. */
  bodyImages: NewsBodyImage[];
  cover: NewsCover | null;
  gallery: NewsGalleryImage[];
  attachments: NewsAttachment[];
  links: NewsLink[];
  ctaHref: string;
  ctaLabel: string;
  eventId: string;
  seasonId: string;
  formUrl: string;
  relatedTeamIds: string[];
  tags: string[];
  surfaces: string[];
  publishAt: string;
  expiresAt: string;
  featuredUntil: string;
  metaTitle: string;
  metaDescription: string;
  credits: string;
  changeNote: string;
};

/** A body image: its Media and the `page` address the body's `img` names. */
export type NewsBodyImage = { id: string; url: string };

export const EMPTY_NEWS_FORM: NewsForm = {
  title: '',
  summary: '',
  body: '',
  bodyImages: [],
  cover: null,
  gallery: [],
  attachments: [],
  links: [],
  ctaHref: '',
  ctaLabel: '',
  eventId: '',
  seasonId: '',
  formUrl: '',
  relatedTeamIds: [],
  tags: [],
  surfaces: [],
  publishAt: '',
  expiresAt: '',
  featuredUntil: '',
  metaTitle: '',
  metaDescription: '',
  credits: '',
  changeNote: '',
};

/**
 * What a version shows its readers (core `Version.Terms`): an approved or restricting one has
 * YK's terms in place of what it asked: its surfaces (YK may have narrowed them), its time (as
 * approved, else when it went live) and its featuring (none once it ended).
 */
export function versionTerms(
  version: NewsVersion,
): Pick<NewsVersion, 'surfaces' | 'publishAt' | 'featuredUntil'> {
  if (!version.approval) {
    return {
      surfaces: version.surfaces,
      publishAt: version.publishAt,
      featuredUntil: version.featuredUntil,
    };
  }
  return {
    surfaces: version.approvedSurfaces ?? version.surfaces,
    publishAt: version.approvedPublishAt ?? version.publishedAt ?? null,
    featuredUntil: version.featuredEndedAt ? null : (version.approvedFeaturedUntil ?? null),
  };
}

/**
 * The editor's fields for a version (the draft, else the one waiting, else the live one), as
 * core starts a new draft from it: with YK's terms, and without its change note (that one
 * said what changed then; core leaves it behind).
 * `imageUrls` are the addresses of the version's images that core's answer names by id
 * only: a body image whose address is unknown is kept by id (core drops it if the body
 * no longer shows it).
 */
export function formFromVersion(
  version: NewsVersion | null | undefined,
  imageUrls: ReadonlyMap<string, string> = new Map(),
): NewsForm {
  if (!version) return { ...EMPTY_NEWS_FORM };
  const terms = versionTerms(version);
  return {
    title: version.title ?? '',
    summary: version.summary ?? '',
    body: version.body ?? '',
    bodyImages: (version.bodyImages ?? []).map((id) => ({ id, url: imageUrls.get(id) ?? '' })),
    cover: version.cover ? { mediaId: version.cover.mediaId, alt: version.cover.alt ?? '' } : null,
    gallery: (version.gallery ?? []).map((row) => ({
      mediaId: row.mediaId,
      alt: row.alt ?? '',
      caption: row.caption ?? '',
    })),
    attachments: (version.attachments ?? []).map((row) => ({
      mediaId: row.mediaId,
      label: row.label ?? '',
    })),
    links: (version.links ?? []).map((row) => ({ url: row.url ?? '', label: row.label ?? '' })),
    ctaHref: version.cta?.href ?? '',
    ctaLabel: version.cta?.label ?? '',
    eventId: version.eventId ?? '',
    seasonId: version.seasonId ?? '',
    formUrl: version.formUrl ?? '',
    relatedTeamIds: [...(version.relatedTeamIds ?? [])],
    tags: [...(version.tags ?? [])],
    surfaces: [...(terms.surfaces ?? [])],
    publishAt: toDatetimeLocal(terms.publishAt),
    expiresAt: toDatetimeLocal(version.expiresAt),
    featuredUntil: toDatetimeLocal(terms.featuredUntil),
    metaTitle: version.seo?.metaTitle ?? '',
    metaDescription: version.seo?.metaDescription ?? '',
    credits: version.credits ?? '',
    changeNote: version.state === 'draft' ? (version.changeNote ?? '') : '',
  };
}

const TAG = /<\/?[a-z][a-z0-9]*(?:\s[^>]*)?>/i;

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * The body as the rich text editor opens it. Records written as plain text (the imported
 * posts, the mobile app) become paragraphs, single line breaks <br>.
 */
export function bodyToHtml(body: string | undefined): string {
  const value = (body ?? '').trim();
  if (!value) return '';
  if (TAG.test(value)) return value;
  return value
    .split(/\n{2,}/)
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => `<p>${escapeHtml(part).replace(/\n/g, '<br>')}</p>`)
    .join('');
}

/** Whether the rich text holds words or a picture (Tiptap writes "<p></p>" for an empty page). */
export function bodyHasContent(html: string): boolean {
  if (/<img\s/i.test(html)) return true;
  return (
    html
      .replace(/<[^>]*>/g, '')
      .replace(/&nbsp;/g, ' ')
      .trim().length > 0
  );
}

/** Splits "a, b ,, c" into tags, dropping empties and repeats. */
export function parseTags(raw: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of raw.split(',')) {
    const tag = part.trim();
    if (tag && !seen.has(tag.toLocaleLowerCase('tr'))) {
      seen.add(tag.toLocaleLowerCase('tr'));
      out.push(tag);
    }
  }
  return out;
}

/**
 * A link address as typed, made whole: "ornek.com" gets https://, so it does not become a
 * link relative to the page. One with a scheme ("mailto:", "javascript:") or a site path is
 * left for core (and the editor's link mark) to allow or refuse.
 */
export function linkHref(raw: string): string {
  const value = raw.trim();
  if (!value || value.startsWith('/') || value.startsWith('#')) return value;
  const scheme = /^[a-z][a-z0-9+.-]*:/i.exec(value);
  // "host:port" is not a scheme
  if (scheme && !/^\d/.test(value.slice(scheme[0].length))) return value;
  return `https://${value}`;
}

/** The `src` of every image the body shows. */
export function bodyImageSources(html: string): string[] {
  const out: string[] = [];
  const pattern = /<img\b[^>]*\bsrc\s*=\s*"([^"]*)"/gi;
  for (let match = pattern.exec(html); match; match = pattern.exec(html)) {
    out.push(match[1].replace(/&amp;/g, '&'));
  }
  return out;
}

/**
 * The body images to name: those the body still shows, and those whose address the editor
 * does not know (core keeps only those the cleaned body shows, and drops the rest itself).
 */
export function shownBodyImages(body: string, images: readonly NewsBodyImage[]): string[] {
  const shown = new Set(bodyImageSources(body));
  const ids: string[] = [];
  for (const image of images) {
    if ((!image.url || shown.has(image.url)) && !ids.includes(image.id)) ids.push(image.id);
  }
  return ids;
}

/** What the editor writes: the version's fields core takes in a draft write. */
export type NewsPayload = Omit<
  NewsContent,
  | 'featuredUntil'
  | 'bodyImages'
  | 'gallery'
  | 'attachments'
  | 'links'
  | 'relatedTeamIds'
  | 'tags'
  | 'surfaces'
  | 'email'
> & {
  bodyImages: string[];
  gallery: NewsGalleryImage[];
  attachments: NewsAttachment[];
  links: NewsLink[];
  relatedTeamIds: string[];
  tags: string[];
  surfaces: string[];
  featuredUntil?: string | null;
  /** Left out while News e-mails are off, or while the request cannot be written yet. */
  email?: NewsEmailPayload;
};

const blank = (value: string) => value.trim() || null;

/**
 * The form as core's version fields: empty optional fields as null, a link row or the button
 * until it has both its address and its words left out (core refuses half a link), the times
 * in UTC. `featuredUntil` only for who may set it (news:approve):
 * left out, core keeps what YK set.
 */
export function payloadFromForm(form: NewsForm, { featured }: { featured: boolean }): NewsPayload {
  const ctaHref = linkHref(form.ctaHref);
  const seo =
    form.metaTitle.trim() || form.metaDescription.trim()
      ? { metaTitle: form.metaTitle.trim(), metaDescription: form.metaDescription.trim() }
      : null;
  const body = bodyHasContent(form.body) ? form.body : '';
  const payload: NewsPayload = {
    title: form.title.trim(),
    summary: form.summary.trim(),
    body,
    bodyImages: shownBodyImages(body, form.bodyImages),
    cover: form.cover ? { mediaId: form.cover.mediaId, alt: form.cover.alt.trim() } : null,
    gallery: form.gallery.map((row) => ({
      mediaId: row.mediaId,
      alt: (row.alt ?? '').trim(),
      caption: (row.caption ?? '').trim(),
    })),
    attachments: form.attachments.map((row) => ({
      mediaId: row.mediaId,
      label: row.label.trim(),
    })),
    links: form.links
      .filter((row) => row.url.trim() && row.label.trim())
      .map((row) => ({ url: linkHref(row.url), label: row.label.trim() })),
    cta: ctaHref && form.ctaLabel.trim() ? { href: ctaHref, label: form.ctaLabel.trim() } : null,
    eventId: blank(form.eventId),
    seasonId: blank(form.seasonId),
    formUrl: form.formUrl.trim() ? linkHref(form.formUrl) : null,
    relatedTeamIds: [...form.relatedTeamIds],
    tags: [...form.tags],
    surfaces: [...form.surfaces],
    publishAt: toRfc3339(form.publishAt) ?? null,
    expiresAt: toRfc3339(form.expiresAt) ?? null,
    seo,
    credits: form.credits.trim(),
    changeNote: form.changeNote.trim(),
  };
  if (featured) payload.featuredUntil = toRfc3339(form.featuredUntil) ?? null;
  return payload;
}

/**
 * A JSON merge patch (RFC 7396) from `before` to `after`: each field that changed, whole (a
 * list replaces the old one, an object is sent whole), null to clear. Nothing when nothing
 * changed.
 */
export function newsMergePatch(before: NewsPayload, after: NewsPayload): NewsDraftPatch {
  const patch: Record<string, unknown> = {};
  for (const key of Object.keys(after) as (keyof NewsPayload)[]) {
    if (JSON.stringify(before[key] ?? null) !== JSON.stringify(after[key] ?? null)) {
      patch[key] = after[key] ?? null;
    }
  }
  return patch as NewsDraftPatch;
}

/** The first write of a new record: what was typed, the defaults left to core. */
export function createBody(
  payload: NewsPayload,
  kind: NewsKind,
  ownerTeamId: string | null,
): Record<string, unknown> {
  const body: Record<string, unknown> = { kind, ...payload };
  if (ownerTeamId) body.ownerTeamId = ownerTeamId;
  // Left out, core chooses the owner Team's sites and those open to everyone, and a
  // duyuru's end 30 days after its publication
  if (!payload.surfaces.length) delete body.surfaces;
  if (!payload.expiresAt) delete body.expiresAt;
  if (body.featuredUntil === null) delete body.featuredUntil;
  if (body.email === null) delete body.email;
  return body;
}

/**
 * What still keeps the draft from being sent, in the editor's words: core checks the same at
 * submission (news_incomplete, news_alt_required, news_expires_required,
 * news_change_note_required).
 */
export function submitBlockers(
  form: NewsForm,
  { kind, published }: { kind: NewsKind; published: boolean },
): string[] {
  const out: string[] = [];
  if (!form.title.trim()) out.push('Başlık yaz.');
  if (!form.summary.trim()) out.push('Özet yaz.');
  if (!bodyHasContent(form.body)) out.push('İçerik yaz.');
  if (!form.surfaces.length) out.push('En az bir yayın yeri seç.');
  if (form.cover && !form.cover.alt.trim()) out.push('Kapak görselinin açıklamasını yaz.');
  if (kind === 'duyuru' && !form.expiresAt) out.push('Duyurunun bitiş tarihini seç.');
  if (form.attachments.some((row) => !row.label.trim())) out.push('Her dosyaya bir ad yaz.');
  if (form.links.some((row) => !row.url.trim() !== !row.label.trim()))
    out.push('Her bağlantının adresini ve adını yaz.');
  if (!form.ctaHref.trim() !== !form.ctaLabel.trim())
    out.push('Düğmenin adresini ve yazısını yaz.');
  if (published && !form.changeNote.trim()) out.push('Değişiklik notu yaz.');
  return out;
}

/** Gallery photos without an alternative text: a warning, never a refusal (core's news_alt_missing). */
export function galleryWithoutAlt(form: NewsForm): number {
  return form.gallery.filter((row) => !(row.alt ?? '').trim()).length;
}

/** A file's name without its extension: an attachment's first label. */
export function fileLabel(name: string): string {
  const base = name.replace(/\.[a-z0-9]{1,5}$/i, '').trim();
  return (base || name).slice(0, NEWS_LIMITS.label);
}

/** YK's terms at approval, as the dialog's fields hold them (times as the date fields show them). */
export type ApprovalTerms = { surfaces: string[]; publishAt: string; featuredUntil: string };

/** What the version waiting asked for: the terms the approval starts from. */
export function approvalTermsOf(version: NewsVersion): ApprovalTerms {
  return {
    surfaces: [...(version.surfaces ?? [])],
    publishAt: toDatetimeLocal(version.publishAt),
    featuredUntil: toDatetimeLocal(version.featuredUntil),
  };
}

/**
 * The approval's terms core takes (docs/news-workflow.md "YK's approval"): only those YK changed.
 * The surfaces when narrowed (never added: the dialog offers only those asked); the time and the
 * featuring when changed, `null` to clear (at once, not featured); left out, as written.
 */
export function approvalBody(
  asked: ApprovalTerms,
  terms: ApprovalTerms,
): Pick<NewsApproveBody, 'surfaces' | 'publishAt' | 'featuredUntil'> {
  const body: Pick<NewsApproveBody, 'surfaces' | 'publishAt' | 'featuredUntil'> = {};
  const surfaces = asked.surfaces.filter((key) => terms.surfaces.includes(key));
  if (surfaces.length !== asked.surfaces.length) body.surfaces = surfaces;
  if (terms.publishAt !== asked.publishAt) body.publishAt = toRfc3339(terms.publishAt) ?? null;
  if (terms.featuredUntil !== asked.featuredUntil) {
    body.featuredUntil = toRfc3339(terms.featuredUntil) ?? null;
  }
  return body;
}

/** What a narrowing of the live News may change (spec §7.3): fewer surfaces, an earlier end, no featuring. */
export type RestrictTerms = { surfaces: string[]; expiresAt: string; endFeatured: boolean };

/** The live version's terms as readers get them: YK's surfaces, its end. */
export function restrictTermsOf(live: NewsVersion): RestrictTerms {
  return {
    surfaces: [...(live.approvedSurfaces ?? live.surfaces ?? [])],
    expiresAt: toDatetimeLocal(live.expiresAt),
    endFeatured: false,
  };
}

/** Whether the live version is featured now (YK's term, not ended by the scheduler). */
export function isFeaturedNow(live: NewsVersion, now = new Date()): boolean {
  // YK's term replaces the version's own once approved (core Version.Terms): none is none
  const until = live.approval ? live.approvedFeaturedUntil : live.featuredUntil;
  if (!until || live.featuredEndedAt) return false;
  const at = Date.parse(until);
  return !Number.isNaN(at) && at > now.getTime();
}

/**
 * The narrowing core takes (POST …/restrict): only what changed; null when nothing did. A
 * surface can only go (the dialog offers those it is on), the end only come earlier (core
 * refuses a later one: news_not_restrictive).
 */
export function restrictBody(
  current: RestrictTerms,
  chosen: RestrictTerms,
  note = '',
): NewsRestrictBody | null {
  const body: NewsRestrictBody = {};
  const surfaces = current.surfaces.filter((key) => chosen.surfaces.includes(key));
  if (surfaces.length !== current.surfaces.length) body.surfaces = surfaces;
  if (chosen.expiresAt && chosen.expiresAt !== current.expiresAt) {
    const at = toRfc3339(chosen.expiresAt);
    if (at) body.expiresAt = at;
  }
  if (chosen.endFeatured) body.endFeatured = true;
  if (!Object.keys(body).length) return null;
  const text = note.trim();
  return text ? { ...body, note: text } : body;
}
