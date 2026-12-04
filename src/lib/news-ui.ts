import { ProblemError } from '@/lib/api/core';
import type {
  NewsCapabilities,
  NewsKind,
  NewsListView,
  NewsSummary,
  NewsView,
} from '@/lib/api/news';
import type { CapabilitiesState } from '@/lib/capabilities-context';
import { coreProblemMessage } from '@/lib/core-problems';
import type { StatusChipKind } from '@/lib/status-chip';

/**
 * Haberler · Duyurular: one menu item (Haberler ve duyurular) with a tab each, as the
 * certificate pages; each kind keeps its own address, so a link or Ctrl+K opens its tab.
 */
export const NEWS_TABS = [
  { href: '/news', label: 'Haberler', kind: 'haber' },
  { href: '/announcements', label: 'Duyurular', kind: 'duyuru' },
] as const satisfies ReadonlyArray<{ href: string; label: string; kind: NewsKind }>;

export type NewsTabHref = (typeof NEWS_TABS)[number]['href'];

/** The menu item's name and the lists' title. */
export const NEWS_AREA_TITLE = 'Haberler ve duyurular';

/** Where a kind's list and records live: /news for haber, /announcements for duyuru. */
export function newsBase(kind: NewsKind): NewsTabHref {
  return kind === 'duyuru' ? '/announcements' : '/news';
}

export const KIND_LABEL: Record<NewsKind, string> = { haber: 'Haber', duyuru: 'Duyuru' };

/** "Haber ekle", "Yeni duyuru": the kind as the first word of a command. */
export const KIND_NEW: Record<NewsKind, string> = { haber: 'Yeni haber', duyuru: 'Yeni duyuru' };

/** The record without a title: "Başlıksız haber". */
export const KIND_UNTITLED: Record<NewsKind, string> = {
  haber: 'Başlıksız haber',
  duyuru: 'Başlıksız duyuru',
};

/** core's `news` capabilities while the switch is on; null while unread, failed or off. */
export function newsCapabilities(state: CapabilitiesState): NewsCapabilities | null {
  if (state.status !== 'ready') return null;
  const news = state.data.news;
  return news?.mode === 'on' ? news : null;
}

/** Whether the person has anything to do with News: writes some, approves, manages or reads all. */
export function showsNews(news: NewsCapabilities | null | undefined): boolean {
  if (!news || news.mode !== 'on') return false;
  return (
    (news.writableTeams?.length ?? 0) > 0 || news.canApprove || news.canManage || news.canReadAll
  );
}

/** Whether the person may start a News: a Team they write for, or the club's (news:manage). */
export function canCreateNews(news: NewsCapabilities | null | undefined): boolean {
  return Boolean(news && ((news.writableTeams?.length ?? 0) > 0 || news.canManage));
}

/**
 * The lists core gives this person, read together: every News for YK and DK (`all`); else the
 * Teams they lead (`team`) and their own (`mine`), a member's drafts and a Leader's own of
 * another Team among them.
 */
export function listViewsFor(news: NewsCapabilities): NewsListView[] {
  if (news.canReadAll) return ['all'];
  return (news.reviewTeams?.length ?? 0) > 0 ? ['team', 'mine'] : ['mine'];
}

/** A News's status as the panel names it (ticket 14's badges). */
export type NewsStatus =
  | 'draft'
  | 'leader'
  | 'review'
  | 'scheduled'
  | 'live'
  | 'expired'
  | 'unpublished'
  | 'archived'
  | 'trashed'
  | 'failing';

export const NEWS_STATUS: Record<NewsStatus, { label: string; chip: StatusChipKind }> = {
  draft: { label: 'Taslak', chip: 'draft' },
  leader: { label: 'Liderde', chip: 'pending' },
  review: { label: 'Onayda', chip: 'pending' },
  scheduled: { label: 'Zamanlandı', chip: 'upcoming' },
  live: { label: 'Yayında', chip: 'live' },
  expired: { label: 'Süresi doldu', chip: 'ended' },
  unpublished: { label: 'Kaldırıldı', chip: 'ended' },
  archived: { label: 'Arşivde', chip: 'neutral' },
  trashed: { label: 'Çöpte', chip: 'neutral' },
  failing: { label: 'Yayın bekliyor', chip: 'pending' },
};

/**
 * A list row's status: what waits (at the Leader, at YK, approved for later), else whether it
 * went out, else a draft. A list row does not say whether a live News expired or was taken
 * off since (core's summary has no `publication`); its page does.
 */
export function summaryStatus(
  row: Pick<NewsSummary, 'state' | 'pendingState' | 'live'>,
): NewsStatus {
  if (row.state === 'trashed') return 'trashed';
  switch (row.pendingState) {
    case 'leader_review':
      return 'leader';
    case 'in_review':
      return 'review';
    case 'approved':
      return 'scheduled';
    default:
      return row.live ? 'live' : 'draft';
  }
}

/** A published News with a draft written over it: the change is not out yet. */
export function hasDraftOverLive(row: Pick<NewsSummary, 'state' | 'live'>): boolean {
  return row.live && row.state === 'draft';
}

/**
 * A record's statuses, first the main one: what waits, else where it stands with its readers,
 * else a draft; "Yayın bekliyor" beside them while its publication fails.
 */
export function viewStatuses(view: NewsView): NewsStatus[] {
  const out: NewsStatus[] = [];
  if (view.trashedAt || view.state === 'trashed') out.push('trashed');
  else if (view.publication === 'archived') out.push('archived');
  else {
    if (view.pending?.state === 'leader_review') out.push('leader');
    else if (view.pending?.state === 'in_review') out.push('review');
    else if (view.pending?.state === 'approved') out.push('scheduled');
    if (view.publication === 'live') out.push('live');
    else if (view.publication === 'expired') out.push('expired');
    else if (view.publication === 'unpublished') out.push('unpublished');
    if (!out.length) out.push('draft');
  }
  if (view.inscribed?.failingSince) out.push('failing');
  return out;
}

/** The list's views: every row, the drafts, those waiting for a decision, the scheduled and the live. */
export type NewsListFilter = 'all' | 'draft' | 'waiting' | 'scheduled' | 'live';

export function matchesFilter(row: NewsSummary, filter: NewsListFilter): boolean {
  const status = summaryStatus(row);
  switch (filter) {
    case 'draft':
      return status === 'draft' || hasDraftOverLive(row);
    case 'waiting':
      return status === 'leader' || status === 'review';
    case 'scheduled':
      return status === 'scheduled';
    case 'live':
      return status === 'live' || (row.live && status !== 'trashed');
    default:
      return true;
  }
}

/** A Team as a person reads it: its Turkish name, else its code; "SKY LAB" for the club. */
export function teamLabel(
  team: { code?: string; displayName?: { tr?: string; en?: string } } | null | undefined,
): string {
  if (!team) return 'SKY LAB';
  return team.displayName?.tr?.trim() || team.displayName?.en?.trim() || team.code || 'Ekip';
}

/** The fields core names in a refusal, as the editor labels them. */
const FIELD_NAMES: Record<string, string> = {
  title: 'Başlık',
  summary: 'Özet',
  body: 'İçerik',
  bodyImages: 'İçerikteki görsel',
  cover: 'Kapak',
  gallery: 'Galeri',
  attachments: 'Dosyalar',
  links: 'Bağlantılar',
  cta: 'Düğme',
  eventId: 'Etkinlik',
  seasonId: 'Sezon',
  formUrl: 'Form bağlantısı',
  relatedTeamIds: 'İlgili ekipler',
  ownerTeamId: 'Ekip',
  tags: 'Etiketler',
  surfaces: 'Yayın yeri',
  publishAt: 'Yayın zamanı',
  expiresAt: 'Bitiş',
  featuredUntil: 'Öne çıkarma',
  seo: 'Arama ve paylaşım',
  credits: 'Künye',
  changeNote: 'Değişiklik notu',
  note: 'Not',
};

/** "links[2].url" → "Bağlantılar"; "cover.alt" → "Kapak". */
export function newsFieldName(field: unknown): string | undefined {
  if (typeof field !== 'string' || !field) return undefined;
  const head = field.split(/[.[]/)[0];
  return FIELD_NAMES[head];
}

const CODE_MESSAGES: Record<string, string> = {
  news_version_conflict: 'Bu kayıt başka bir yerde değişti. Yenileyip devam et.',
  news_if_match_required: 'Kaydın sürümü gönderilemedi. Yenileyip devam et.',
  news_not_writable: 'Bu ekip adına yazamazsın.',
  news_member_authoring_off: 'Bu ekipte haberleri yalnız liderler yazıyor.',
  news_featured_not_allowed: 'Öne çıkarmayı yalnız YK ayarlar.',
  news_view_not_allowed: 'Bu listeyi görme yetkin yok.',
  news_trashed: 'Kayıt çöpte.',
  news_not_trashable: 'Yayımlanmış ya da onay bekleyen kayıt çöpe atılamaz.',
  news_link_invalid: 'Bağlantı https://, http:// ya da mailto: ile başlamalı.',
  news_surface_not_allowed: 'Bu yayın yerini seçemezsin.',
  news_event_not_published: 'Etkinlik yayımlanmamış ya da arşivde.',
  news_season_invalid: 'Sezon bulunamadı ya da arşivde.',
  news_team_invalid: 'Ekip bulunamadı.',
  news_schedule_invalid:
    'Tarihler uygun değil: yayın en çok 90 gün sonrası, bitiş yayından sonra, öne çıkarma en çok 30 gün.',
  news_expires_required: 'Duyurunun bitiş tarihi gerekli.',
  news_media_invalid: 'Bir görsel ya da dosya artık kullanılamıyor. Kaldırıp yeniden yükle.',
  news_media_rejected: 'Bir dosya taramadan geçmedi. Kaldırıp temiz bir kopya yükle.',
  news_kind_immutable: 'Tür ve ekip sonradan değiştirilemez.',
  news_body_too_large: 'Metin çok uzun.',
  news_not_reviewer: 'Ön onay bu ekibin liderlerinde.',
  news_not_approver: "Onay YK'da.",
  news_not_withdrawable: 'Bu sürümü geri çekemezsin.',
  news_restrict_not_allowed: "Yayından kaldırma ekibin liderlerinde ve YK'da.",
  news_archive_not_allowed: "Arşivleme YK'da.",
  news_decision_not_allowed: 'Bu kararı veremezsin.',
  news_version_not_found: 'Sürüm bulunamadı.',
  news_not_pending: 'Bu sürüm için karar verilmiş. Güncel hâli yüklendi.',
  news_version_changed: 'Bekleyen sürüm değişti. Güncel hâli yüklendi; yeniden bak.',
  news_no_draft: 'Gönderilecek taslak yok.',
  news_no_change: 'Taslakta yayındaki hâlden farklı bir şey yok.',
  news_featured_limit: 'Aynı anda en çok 5 kayıt öne çıkar; 5’i de dolu.',
  news_not_published: 'Kayıt yayında değil.',
  news_archived: 'Kayıt arşivde.',
  news_not_archived: 'Kayıt arşivde değil.',
  news_slug_unavailable: 'Bu başlık için adres bulunamadı; başlığı değiştir.',
  news_alt_required: 'Kapak görselinin açıklamasını yaz.',
  news_change_note_required: 'Yayındaki kaydı değiştirirken değişiklik notu yaz.',
  news_note_required: 'Gerekçe yaz.',
  news_not_restrictive: 'Bu değişiklik onay gerektiriyor.',
  news_email_not_requested: 'Bu sürüm e-posta istemiyor.',
  directory_unavailable: 'Ekip bilgisi okunamadı. Biraz sonra tekrar dene.',
};

/**
 * A Turkish sentence for core's News refusal (docs/news-workflow.md "Problem codes"): the
 * field it names where it helps; anything else is the panel's shared problem text.
 */
export function newsProblemMessage(error: unknown, fallback: string): string {
  if (error instanceof ProblemError && error.code) {
    const field = newsFieldName(error.fields.field);
    switch (error.code) {
      case 'news_field_invalid':
        return field ? `${field} geçersiz ya da çok uzun.` : 'Bir alan geçersiz ya da çok uzun.';
      case 'news_incomplete':
        return field
          ? `Göndermek için eksik: ${field.toLocaleLowerCase('tr')}.`
          : 'Göndermek için eksik alan var.';
      case 'news_link_invalid':
        return field
          ? `${field}: adres https://, http:// ya da mailto: ile başlamalı.`
          : CODE_MESSAGES.news_link_invalid;
      default:
        if (CODE_MESSAGES[error.code]) return CODE_MESSAGES[error.code];
    }
  }
  if (error instanceof ProblemError && error.status === 412)
    return CODE_MESSAGES.news_version_conflict;
  return coreProblemMessage(error, fallback);
}

/** Whether a refusal means the record moved on: reload it before anything else. */
export function isStaleNews(error: unknown): boolean {
  return (
    error instanceof ProblemError &&
    (error.status === 412 ||
      error.code === 'news_version_changed' ||
      error.code === 'news_not_pending')
  );
}
