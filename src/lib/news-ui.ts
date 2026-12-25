import { ProblemError } from '@/lib/api/core';
import type {
  NewsCapabilities,
  NewsEmail,
  NewsKind,
  NewsListView,
  NewsPeople,
  NewsPendingSummary,
  NewsSiteRequest,
  NewsSummary,
  NewsSurface,
  NewsSurfaceOutcome,
  NewsSurfaceRequest,
  NewsSurfaceRequestState,
  NewsEvent,
  NewsVersion,
  NewsVersionState,
  NewsView,
} from '@/lib/api/news';
import type { CapabilitiesState } from '@/lib/capabilities-context';
import { coreProblemMessage } from '@/lib/core-problems';
import { FORMAT_LABEL } from '@/lib/news-email';
import type { StatusChipKind } from '@/lib/status-chip';

/**
 * Haberler · Duyurular: one menu item (Haberler ve duyurular) with a tab each, as the
 * certificate pages; each kind keeps its own address, so a link or Ctrl+K opens its tab.
 */
export const NEWS_TABS = [
  { href: '/news', label: 'Haberler', kind: 'haber' },
  { href: '/announcements', label: 'Duyurular', kind: 'duyuru' },
] as const satisfies ReadonlyArray<{ href: string; label: string; kind: NewsKind }>;

export type NewsKindHref = (typeof NEWS_TABS)[number]['href'];

/** The decisions waiting (ticket 15): the Leader's review and YK's approval, both kinds. */
export const NEWS_QUEUE_HREF = '/news/queue';
/** What a Team's own site shows: its Leaders take News off it and pin them. */
export const NEWS_SITE_HREF = '/news/site';
/** The publication's health: what fails to reach the sites, the consistency check. */
export const NEWS_HEALTH_HREF = '/news/health';
/** What came of a year's News, by month and by Team. */
export const NEWS_YEAR_HREF = '/news/results';

export type NewsTabHref =
  | NewsKindHref
  | typeof NEWS_QUEUE_HREF
  | typeof NEWS_SITE_HREF
  | typeof NEWS_HEALTH_HREF
  | typeof NEWS_YEAR_HREF;

/** Who sees "Onay bekleyenler": a Leader (their Teams' review), YK and ADMIN, and DK reading. */
export function showsQueue(news: NewsCapabilities | null | undefined): boolean {
  if (!news || news.mode !== 'on') return false;
  return (
    news.canApprove ||
    news.canReadAll ||
    (news.reviewTeams?.length ?? 0) > 0 ||
    showsSiteRequests(news)
  );
}

/**
 * Whether core has the Teams' sites' requests and the person answers or reads them: the sites'
 * Leaders, YK and ADMIN; DK reads (its `sites` is empty). An older core leaves `sites` out.
 */
export function showsSiteRequests(news: NewsCapabilities | null | undefined): boolean {
  if (!news || news.mode !== 'on' || !news.sites) return false;
  return news.sites.length > 0 || news.canReadAll;
}

/** Who sees a Team's site and what it shows: its Leaders, YK and ADMIN every one. */
export function showsSites(news: NewsCapabilities | null | undefined): boolean {
  return Boolean(news && news.mode === 'on' && news.sites?.length);
}

/** "Sitemiz" for a Leader, "Ekip siteleri" for YK and ADMIN, whose sites they are not. */
export function sitesLabel(news: NewsCapabilities | null | undefined): string {
  return news && (news.canApprove || news.canManage) ? 'Ekip siteleri' : 'Sitemiz';
}

/** Who sees "Yayın durumu": YK and ADMIN (who run the check), DK reading its report. */
export function showsHealth(news: NewsCapabilities | null | undefined): boolean {
  if (!news || news.mode !== 'on') return false;
  return news.canManage || news.canReadAll;
}

/** Whom core answers a year's results: who reads every News, and a Leader for their Teams. */
export function readsYear(news: NewsCapabilities | null | undefined): boolean {
  if (!news || news.mode !== 'on') return false;
  return news.canReadAll || news.canApprove || (news.reviewTeams?.length ?? 0) > 0;
}

/**
 * The area's tabs for this person: the two kinds, then the queue and the health they may see.
 * `year`: core has a year's results for them.
 */
export function newsTabsFor(
  news: NewsCapabilities | null | undefined,
  year = false,
): Array<{ href: NewsTabHref; label: string }> {
  const tabs: Array<{ href: NewsTabHref; label: string }> = NEWS_TABS.map(({ href, label }) => ({
    href,
    label,
  }));
  if (showsQueue(news)) tabs.push({ href: NEWS_QUEUE_HREF, label: 'Onay bekleyenler' });
  if (showsSites(news)) tabs.push({ href: NEWS_SITE_HREF, label: sitesLabel(news) });
  if (showsHealth(news)) tabs.push({ href: NEWS_HEALTH_HREF, label: 'Yayın durumu' });
  if (year) tabs.push({ href: NEWS_YEAR_HREF, label: 'Sonuçlar' });
  return tabs;
}

/** The menu item's name and the lists' title. */
export const NEWS_AREA_TITLE = 'Haberler ve duyurular';

/** Where a kind's list and records live: /news for haber, /announcements for duyuru. */
export function newsBase(kind: NewsKind): NewsKindHref {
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
    (news.writableTeams?.length ?? 0) > 0 ||
    news.canApprove ||
    news.canManage ||
    news.canReadAll ||
    showsSites(news)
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
 * A list row's status: what waits (at the Leader, at YK, approved for later), else where it
 * stands with its readers (core's `publication`: expired, taken off, archived), else whether
 * it went out, else a draft. An older core leaves `publication` out: then a row says only
 * whether it went out, and its page says the rest.
 */
export function summaryStatus(
  row: Pick<NewsSummary, 'state' | 'pendingState' | 'live' | 'publication'>,
): NewsStatus {
  if (row.state === 'trashed') return 'trashed';
  if (row.publication === 'archived') return 'archived';
  switch (row.pendingState) {
    case 'leader_review':
      return 'leader';
    case 'in_review':
      return 'review';
    case 'approved':
      return 'scheduled';
  }
  switch (row.publication) {
    case 'live':
      return 'live';
    case 'expired':
      return 'expired';
    case 'unpublished':
      return 'unpublished';
    case 'none':
      return 'draft';
    default:
      return row.live ? 'live' : 'draft';
  }
}

/** A published News with a draft written over it: the change is not out yet. */
export function hasDraftOverLive(
  row: Pick<NewsSummary, 'state' | 'live' | 'publication'>,
): boolean {
  return row.live && row.state === 'draft' && (row.publication ?? 'live') === 'live';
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

/**
 * The list's views: every row, the drafts, those waiting for a decision, the scheduled, the
 * live, and those taken off the surfaces (expired, unpublished, archived).
 */
export type NewsListFilter = 'all' | 'draft' | 'waiting' | 'scheduled' | 'live' | 'ended';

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
      // An older core says only whether it went out
      return row.publication
        ? row.publication === 'live' && status !== 'trashed'
        : status === 'live' || (row.live && status !== 'trashed');
    case 'ended':
      return (
        status !== 'trashed' &&
        (row.publication === 'expired' ||
          row.publication === 'unpublished' ||
          row.publication === 'archived')
      );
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
  seasonId: 'Yıl',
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
  email: 'E-posta',
};

/** An approval that would leave the News on no surface: said before core is asked, too. */
export const NONE_ACCEPTED_TEXT =
  'Kabul eden yayın yeri yok. Yanıtı bekle, ekibin yerine yanıtla ya da geri gönder.';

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
  news_surface_not_accepted: NONE_ACCEPTED_TEXT,
  news_site_not_allowed: "Bu sitenin kararı kendi liderlerinde ve YK'da.",
  news_pin_limit: 'Bu sitede 3 sabit haber var. Önce birinin sabitlemesini kaldır.',
  news_event_not_published: 'Etkinlik yayımlanmamış ya da arşivde.',
  news_season_invalid: 'Yıl bulunamadı ya da arşivde.',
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
  news_media_remove_not_allowed: 'Görseli yalnız YK ve yöneticiler kaldırabilir.',
  news_media_not_found: 'Bu görsel kayıtta yok. Güncel hâli yüklendi.',
  news_media_removed: 'Bu görsel zaten kaldırılmış. Güncel hâli yüklendi.',
  news_not_published: 'Kayıt yayında değil.',
  news_archived: 'Kayıt arşivde.',
  news_not_archived: 'Kayıt arşivde değil.',
  news_slug_unavailable: 'Bu başlık için adres bulunamadı; başlığı değiştir.',
  news_alt_required: 'Kapak görselinin açıklamasını yaz.',
  news_change_note_required: 'Yayındaki kaydı değiştirirken değişiklik notu yaz.',
  news_note_required: 'Gerekçe yaz.',
  news_not_restrictive: 'Bu değişiklik onay gerektiriyor.',
  news_email_not_requested: 'Bu sürüm e-posta istemiyor.',
  news_email_off: 'E-posta gönderimi kapalı.',
  news_email_decision_required:
    'Bu sürüm e-posta da istiyor ama kararın gönderilmedi. Sayfayı yenile, kitleye bakıp yeniden karar ver.',
  news_email_audience_required: 'E-postanın kime gideceği seçilmemiş.',
  news_email_audience_not_allowed:
    'Bu kitleyi seçemezsin: liderler kendi ekiplerine, YK kayıtlı herkese gönderir.',
  news_email_year_changed: 'Kitledeki yıl bugünün yılı değil; kitle yeniden seçilmeli.',
  news_email_year_unavailable: 'Bugün üyelik yılı yok; yılın üyelerine gönderilemez.',
  news_email_already_sent: 'E-posta bu kitleye gitmiş ya da gitmek üzere.',
  news_email_sending:
    "E-posta şu an SkyNotify'a veriliyor; geri çekilemez. Biraz sonra yeniden bak.",
  news_email_test_limit: 'Dakikada en çok 3 deneme gönderilir. Biraz sonra tekrar dene.',
  news_email_no_address: 'Hesabında e-posta alabilecek bir adres yok.',
  news_email_unavailable: 'E-posta servisine ulaşılamadı. Biraz sonra tekrar dene.',
  directory_unavailable: 'Ekip bilgisi okunamadı. Biraz sonra tekrar dene.',
  news_not_manager: 'Tutarlılık denetimini YK çalıştırır.',
  news_publisher_off: 'Yayıncı kurulu değil; karşılaştırılacak bir şey yok.',
  news_inscribed_unavailable:
    'Siteler sonuna kadar okunamadı; denetim yarıda kaldı. Biraz sonra tekrar dene.',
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

/** A waiting version is reminded after 48 hours (core's scheduler); the queue marks it. */
export const NEWS_OVERDUE_MS = 48 * 60 * 60 * 1000;

/** Since when a version waits for its decider: YK from the Leader's forward, else its submission. */
export function waitingSince(pending: NewsPendingSummary | null | undefined): string | null {
  if (!pending) return null;
  if (pending.state === 'in_review') return pending.leaderReviewedAt ?? pending.submittedAt ?? null;
  return pending.submittedAt ?? null;
}

/** "3 sa", "2 gün": how long a version has waited, for the queue. */
export function waitedText(since: string | null, now: Date): string {
  if (!since) return '—';
  const at = Date.parse(since);
  if (Number.isNaN(at)) return '—';
  const minutes = Math.max(0, Math.floor((now.getTime() - at) / 60_000));
  if (minutes < 60) return `${minutes} dk`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours} sa`;
  return `${Math.floor(hours / 24)} gün`;
}

export function isOverdue(since: string | null, now: Date): boolean {
  if (!since) return false;
  const at = Date.parse(since);
  return !Number.isNaN(at) && now.getTime() - at >= NEWS_OVERDUE_MS;
}

/** A person core named in the answer, or "—" (no row, system, an older core). */
export function personName(people: NewsPeople | null | undefined, id: string | null | undefined) {
  if (!id) return '—';
  return people?.[id]?.displayName?.trim() || '—';
}

/** The decisions a person waits on, as core lists them. */
export type NewsQueueKind = 'approval' | 'review';

/**
 * The lists the queue reads for this person: YK and ADMIN the approval queue and every
 * Team's Leader review; a Leader their Teams' review; DK every News (and the queue keeps
 * those waiting), reading only.
 */
export function queueViewsFor(news: NewsCapabilities): NewsListView[] {
  if (news.canApprove) return ['queue', 'review'];
  if (news.canReadAll) return ['all'];
  return (news.reviewTeams?.length ?? 0) > 0 ? ['review'] : [];
}

/** Which decision a row waits for; null when none does. */
export function queueKindOf(row: Pick<NewsSummary, 'pendingState'>): NewsQueueKind | null {
  if (row.pendingState === 'in_review') return 'approval';
  if (row.pendingState === 'leader_review') return 'review';
  return null;
}

/** A version's state in the history. */
export const VERSION_STATE: Record<NewsVersionState, { label: string; chip: StatusChipKind }> = {
  draft: { label: 'Taslak', chip: 'draft' },
  leader_review: { label: 'Liderde', chip: 'pending' },
  in_review: { label: 'Onayda', chip: 'pending' },
  approved: { label: 'Zamanlandı', chip: 'upcoming' },
  live: { label: 'Yayında', chip: 'live' },
  superseded: { label: 'Önceki yayın', chip: 'ended' },
  returned: { label: 'Geri gönderildi', chip: 'neutral' },
  rejected: { label: 'Reddedildi', chip: 'cancelled' },
  dropped: { label: 'Karar gelmedi', chip: 'neutral' },
  withdrawn: { label: 'Geri çekildi', chip: 'neutral' },
};

/** The audit record's rows (core `news_events.kind`) as the timeline names them. */
export const NEWS_EVENT_LABEL: Record<string, string> = {
  created: 'Oluşturuldu',
  trashed: 'Çöpe atıldı',
  submitted: 'Gönderildi',
  withdrawn: 'Geri çekildi',
  forwarded: "Lider YK'ya iletti",
  leader_returned: 'Lider geri gönderdi',
  leader_rejected: 'Lider reddetti',
  approved: 'Onaylandı',
  returned: 'YK geri gönderdi',
  rejected: 'YK reddetti',
  approval_dropped: 'Onay düştü',
  published: 'Yayına girdi',
  restricted: 'Kısıtlandı',
  unpublished: 'Yayından kaldırıldı',
  expired: 'Süresi doldu',
  featured_ended: 'Öne çıkarma bitti',
  dropped: 'Karar gelmedi, taslağa döndü',
  archived: 'Arşivlendi',
  unarchived: 'Arşivden çıkarıldı',
  version_restored: 'Eski sürümden taslak açıldı',
  media_left_out: 'Kullanılamayan görsel ya da dosya çıkarıldı',
  media_removed: 'Görsel kaldırıldı',
  synced: 'Sitelere yazıldı',
  sync_archived: 'Sitelerden kaldırıldı',
  sync_drift: 'Sitelerdeki kayıt başkası tarafından değiştirilmişti; düzeltildi',
  sync_recreated: 'Sitelerdeki kayıt yeniden yazıldı',
  sync_missing: 'Sitelerde kaldırılacak kayıt bulunamadı',
  sync_stopped: 'Sitelere yazma durdu',
  reapplied: 'Yeniden yazılması istendi',
  email_sent: "E-posta SkyNotify'a verildi",
  email_failed: 'E-posta gönderilemedi',
  email_cancelled: 'E-posta iptal edildi',
  email_test: 'Deneme e-postası gönderildi',
  surface_requested: 'Ekip sitesine soruldu',
  surface_accepted: 'Site kabul etti',
  surface_declined: 'Site geri çevirdi',
  surface_dropped: 'Kabul etmeyen site çıkarıldı',
  surface_removed: 'Siteden kaldırıldı',
  surface_pinned: 'Sitede sabitlendi',
  surface_unpinned: 'Sabitleme kaldırıldı',
};

/** The tone a row takes in the timeline. */
export function eventTone(kind: string): 'neutral' | 'brand' | 'success' | 'warning' | 'danger' {
  switch (kind) {
    case 'approved':
    case 'published':
    case 'synced':
    case 'email_sent':
    case 'surface_accepted':
      return 'success';
    case 'surface_requested':
    case 'submitted':
    case 'forwarded':
      return 'brand';
    case 'rejected':
    case 'leader_rejected':
    case 'sync_stopped':
    case 'sync_missing':
    case 'email_failed':
      return 'danger';
    case 'returned':
    case 'leader_returned':
    case 'approval_dropped':
    case 'dropped':
    case 'sync_drift':
    case 'unpublished':
    case 'restricted':
    case 'media_removed':
    case 'email_cancelled':
    case 'surface_declined':
    case 'surface_dropped':
    case 'surface_removed':
      return 'warning';
    default:
      return 'neutral';
  }
}

/** Why someone could do it, as the timeline says it beside their name. */
export const ACTOR_BASIS: Record<string, string> = {
  leader: 'lider',
  member: 'ekip üyesi',
  manager: 'YK',
  approver: 'YK',
  system: 'sistem',
  import: 'içe aktarma',
};

/** The consistency check's kinds of difference, as the health page names them. */
export const DIFFERENCE_LABEL: Record<string, string> = {
  not_written: 'Henüz yazılmamış',
  stale: 'Güncellenecek',
  missing: 'Sitelerde yok',
  archived_in_inscribed: 'Sitelerde arşivde',
  live_in_inscribed: 'Sitelerde hâlâ yayında',
  core_id: 'Kimlik tutmuyor',
  core_version: 'Sürüm tutmuyor',
  data: 'İçerik tutmuyor',
  foreign_write: 'Başkası yazmış',
  unknown: 'core bilmiyor',
};

/** The counts of a report that are not differences. */
export const REPORT_COUNT_LABEL: Record<string, string> = {
  live: 'Sitelerde yayında',
  archived: 'Sitelerde arşivde',
  checked: 'Karşılaştırılan',
  pending: 'Sırada bekleyen',
};

/** A diff's field as the history names it (the editor's labels). */
export function diffFieldName(field: string): string {
  return newsFieldName(field) ?? field;
}

/** Text of HTML for a diff line: tags out, white space folded. */
function plainText(html: string): string {
  return html
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

const DIFF_DAY = new Intl.DateTimeFormat('tr-TR', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Europe/Istanbul',
});

/** A field's value in a diff, short enough for a line: names for surfaces, dates, counts. */
export function diffValueText(
  field: string,
  value: unknown,
  surfaceName: (key: string) => string = (key) => key,
): string {
  if (value === null || value === undefined || value === '') return '—';
  if (Array.isArray(value)) {
    if (!value.length) return '—';
    if (field === 'surfaces') return value.map((key) => surfaceName(String(key))).join(', ');
    if (field === 'tags') return value.join(', ');
    if (field === 'links')
      return value
        .map((link) =>
          link && typeof link === 'object'
            ? String((link as { label?: string }).label ?? (link as { url?: string }).url ?? '')
            : '',
        )
        .filter(Boolean)
        .join(', ');
    return `${value.length} öğe`;
  }
  if (typeof value === 'string') {
    if (/^\d{4}-\d{2}-\d{2}T/.test(value)) {
      const at = new Date(value);
      if (!Number.isNaN(at.getTime())) return DIFF_DAY.format(at);
    }
    const text = field === 'body' ? plainText(value) : value;
    return text.length > 240 ? `${text.slice(0, 239)}…` : text || '—';
  }
  if (typeof value === 'boolean') return value ? 'Evet' : 'Hayır';
  if (typeof value === 'object') {
    const v = value as Record<string, unknown>;
    if (field === 'cover') return v.alt ? `Kapak: ${String(v.alt)}` : 'Kapak';
    if (field === 'cta') return [v.label, v.href].filter(Boolean).join(' · ') || '—';
    if (field === 'seo')
      return [v.metaTitle, v.metaDescription].filter(Boolean).map(String).join(' · ') || '—';
    if (field === 'email') {
      if (!v.requested) return 'E-posta yok';
      const email = value as NewsEmail;
      const teams = email.audience?.teamIds?.length ?? 0;
      const to = email.audience?.all
        ? 'Kayıtlı herkes'
        : email.audience?.yearMembers
          ? 'Yılın üyeleri'
          : teams
            ? `${teams} ekip`
            : '';
      return ['E-posta istendi', to, email.format ? FORMAT_LABEL[email.format] : '']
        .filter(Boolean)
        .join(' · ');
    }
  }
  return String(value);
}

/** One line of the home page's "Yapılacaklar" (dashboard/home TodoRow's shape). */
export type NewsTodoRow = {
  key: string;
  title: string;
  detail?: string;
  href: string;
  tone: 'danger' | 'warning' | 'neutral';
};

/**
 * The home page's lines for the decisions waiting on the person: YK's approvals ("N haber ve
 * duyuru onayını bekliyor") and the Leaders' reviews ("… ön onayını bekliyor"), each to its
 * view of the queue; one past 48 hours makes its line a warning.
 */
export function newsTodoRows(
  rows: readonly Pick<NewsSummary, 'pendingState' | 'pending' | 'state'>[],
  now: Date,
): NewsTodoRow[] {
  const out: NewsTodoRow[] = [];
  const lines: Array<{ kind: NewsQueueKind; key: string; text: string }> = [
    { kind: 'approval', key: 'news-approval', text: 'onayını bekliyor' },
    { kind: 'review', key: 'news-review', text: 'ön onayını bekliyor' },
  ];
  for (const line of lines) {
    const waiting = rows.filter((row) => row.state !== 'trashed' && queueKindOf(row) === line.kind);
    if (!waiting.length) continue;
    const late = waiting.filter((row) => isOverdue(waitingSince(row.pending), now)).length;
    out.push({
      key: line.key,
      title: `${waiting.length} haber ve duyuru ${line.text}`,
      detail: late ? `${late} tanesi 48 saati geçti` : undefined,
      href: `${NEWS_QUEUE_HREF}?view=${line.kind}`,
      tone: late ? 'warning' : 'neutral',
    });
  }
  return out;
}

/**
 * The home page's line for the versions asking for the person's site, not answered yet. Not for
 * YK, who may answer in the Leaders' place but is not the one waited on.
 */
export function siteTodoRow(items: readonly NewsSiteRequest[], now: Date): NewsTodoRow | null {
  const waiting = items.filter((item) => item.state === 'waiting' && item.canAnswer);
  if (!waiting.length) return null;
  const late = waiting.filter((item) => isOverdue(item.askedAt, now)).length;
  return {
    key: 'news-site',
    title: `${waiting.length} haber ve duyuru sitende yayımlanmak için yanıtını bekliyor`,
    detail: late ? `${late} tanesi 48 saati geçti` : undefined,
    href: `${NEWS_QUEUE_HREF}?view=site`,
    tone: late ? 'warning' : 'neutral',
  };
}

/** Whether the home page asks for that line. */
export function asksSiteTodo(news: NewsCapabilities | null | undefined): boolean {
  return showsSites(news) && !news?.canApprove && !news?.canManage;
}

/** The lists the home page reads for those lines: YK both, a Leader their Teams' review. */
export function todoViewsFor(news: NewsCapabilities | null | undefined): NewsListView[] {
  if (!news || news.mode !== 'on') return [];
  if (news.canApprove) return ['queue', 'review'];
  return (news.reviewTeams?.length ?? 0) > 0 ? ['review'] : [];
}

/**
 * A surface's name: from the first list that has its key (the capabilities' surfaces, then core's
 * whole register, GET /v1/news/surfaces), else its key.
 */
export function surfaceNamer(
  ...lists: Array<ReadonlyArray<{ key: string; name: string }> | null | undefined>
): (key: string) => string {
  return (key) => {
    for (const list of lists) {
      const name = list?.find((surface) => surface.key === key)?.name;
      if (name) return name;
    }
    return key;
  };
}

/** The numbers' possessive endings the featuring line needs ("3'ü", "5'i"). */
const POSSESSIVE: Record<number, string> = {
  0: 'ı',
  1: 'i',
  2: 'si',
  3: 'ü',
  4: 'ü',
  5: 'i',
  6: 'sı',
  7: 'si',
  8: 'i',
  9: 'u',
  10: 'u',
};

/** Their "from" endings ("5'ten"). */
const ABLATIVE: Record<number, string> = {
  1: 'den',
  2: 'den',
  3: 'ten',
  4: 'ten',
  5: 'ten',
  6: 'dan',
  7: 'den',
  8: 'den',
  9: 'dan',
  10: 'dan',
};

/**
 * The featuring limit as YK's decision reads it ("5'ten 3'ü dolu"): the other records featured
 * now or approved to be, this one left out (its own featuring is what is being decided).
 */
export function featuredCountText(
  list: { limit: number; items: ReadonlyArray<{ id: string }> } | null | undefined,
  newsId?: string | null,
): string | null {
  if (!list || !list.limit) return null;
  const taken = list.items.filter((item) => item.id !== newsId).length;
  const ending = (n: number) => POSSESSIVE[n] ?? '';
  const of = `${list.limit}'${ABLATIVE[list.limit] ?? 'den'}`;
  if (!taken) return `Öne çıkan kayıt yok (aynı anda en çok ${list.limit}).`;
  if (taken >= list.limit) {
    return `Öne çıkan: ${of} ${list.limit}'${ending(list.limit)} de dolu; önce birinin öne çıkarmasını bitir.`;
  }
  return `Öne çıkan: ${of} ${taken}'${ending(taken)} dolu.`;
}

/** An image a record names somewhere: its Media id and where it shows ("Kapak", "Galeri"). */
export type RemovableImage = { id: string; places: string[] };

/** Where an image a version links shows, by core's link role. */
const IMAGE_PLACE: Record<string, string> = {
  cover: 'Kapak',
  gallery: 'Galeri',
  body: 'İçerik',
  og: 'Paylaşım görseli',
};

/**
 * The images "Görseli kaldır" may take off the record, each once with the places it shows: core's
 * list of what every version links (an older version's too), else what the live, waiting and draft
 * versions name.
 */
export function removableImages(
  view: Pick<NewsView, 'draft' | 'pending' | 'live' | 'media'> | null | undefined,
): RemovableImage[] {
  if (view?.media) {
    return view.media
      .map((link) => ({
        id: link.mediaId,
        places: Object.keys(IMAGE_PLACE)
          .filter((role) => link.roles.includes(role))
          .map((role) => IMAGE_PLACE[role]),
      }))
      .filter((image) => image.places.length > 0);
  }
  const byId = new Map<string, RemovableImage>();
  const add = (id: string | null | undefined, place: string) => {
    if (!id) return;
    const row = byId.get(id) ?? { id, places: [] };
    if (!row.places.includes(place)) row.places.push(place);
    byId.set(id, row);
  };
  for (const version of [view?.live, view?.pending, view?.draft]) {
    if (!version) continue;
    add(version.cover?.mediaId, 'Kapak');
    for (const photo of version.gallery ?? []) add(photo.mediaId, 'Galeri');
    for (const id of version.bodyImages ?? []) add(id, 'İçerik');
    add(version.seo?.ogImageMediaId, 'Paylaşım görseli');
  }
  return [...byId.values()];
}

/** A site's answer to a version, as the queue and the record name it. */
export const SITE_REQUEST_STATE: Record<
  NewsSurfaceRequestState,
  { label: string; chip: StatusChipKind }
> = {
  waiting: { label: 'Yanıt bekliyor', chip: 'pending' },
  accepted: { label: 'Kabul etti', chip: 'active' },
  declined: { label: 'Geri çevirdi', chip: 'cancelled' },
  dropped: { label: 'Çıkarıldı', chip: 'ended' },
  removed: { label: 'Kaldırıldı', chip: 'ended' },
};

/** Why a site does not show the version, in its Leaders' words where they wrote any. */
export function siteRequestReason(
  request: Pick<NewsSurfaceRequest, 'state' | 'note'>,
): string | null {
  const note = request.note?.trim();
  switch (request.state) {
    case 'declined':
    case 'removed':
      // Declined without a reason: the site's Leaders took the News off while this version waited
      return note ? `Gerekçe: ${note}` : 'Haber bu siteden kaldırıldı';
    case 'dropped':
      return 'Onayda çıkarıldı; bu sitede yayımlanmaz.';
    default:
      return null;
  }
}

/** What a site's audit row says of the News there, by core's kind. */
const SITE_EVENT_STATE: Partial<Record<string, NewsSurfaceRequestState>> = {
  surface_declined: 'declined',
  surface_dropped: 'dropped',
  surface_removed: 'removed',
};

/**
 * The sites that do not show what YK approved last, with why. core keeps the requests on the
 * waiting version alone, so once it is decided the audit record says it: from the approval on, a
 * site's last answer that kept or took the News off it. A site narrowed out by the owner Team, or
 * back on the News since, is not among them.
 */
export function leftSites(
  view: Pick<NewsView, 'live' | 'publication'>,
  events: readonly NewsEvent[],
): NewsSurfaceRequest[] {
  const last = view.live?.number ?? Number.POSITIVE_INFINITY;
  const approved = events
    .filter((event) => event.kind === 'approved' && (event.versionNumber ?? 0) <= last)
    .reduce((latest, event) => Math.max(latest, event.versionNumber ?? 0), 0);
  if (!approved) return [];
  const until = view.live ? last : approved;
  const shows =
    view.publication === 'live' ? (view.live?.approvedSurfaces ?? view.live?.surfaces ?? []) : [];
  const left = new Map<string, NewsSurfaceRequest>();
  for (const event of events) {
    const number = event.versionNumber ?? 0;
    const state = SITE_EVENT_STATE[event.kind];
    if (number < approved || number > until) continue;
    if (event.kind === 'surface_accepted') event.surfaces?.forEach((key) => left.delete(key));
    // Never out: only what its site took off says why it came back as a draft
    if (!state || (!view.live && state !== 'removed')) continue;
    for (const surface of event.surfaces ?? []) {
      if (shows.includes(surface)) continue;
      // The approval drops a site that declined too: its own answer says why
      if (state === 'dropped' && left.get(surface)?.state === 'declined') continue;
      left.set(surface, {
        surface,
        state,
        askedAt: event.occurredAt,
        decidedBy: event.actorId,
        decidedAt: event.occurredAt,
        note: event.note,
      });
    }
  }
  return [...left.values()];
}

/**
 * The sites that declined the version that came back last, from the audit record: core keeps the
 * answers on the waiting version alone.
 */
export function declinedBefore(
  view: Pick<NewsView, 'live' | 'pending' | 'lastDecided'>,
  events: readonly NewsEvent[],
): NewsSurfaceRequest[] {
  const number = view.lastDecided?.number;
  if (view.pending || !number || (view.live && view.live.number > number)) return [];
  const last = new Map<string, NewsSurfaceRequest>();
  for (const event of events) {
    if (event.versionNumber !== number) continue;
    if (event.kind === 'surface_accepted') event.surfaces?.forEach((key) => last.delete(key));
    if (event.kind !== 'surface_declined') continue;
    for (const surface of event.surfaces ?? []) {
      last.set(surface, {
        surface,
        state: 'declined',
        askedAt: event.occurredAt,
        decidedBy: event.actorId,
        decidedAt: event.occurredAt,
        note: event.note,
      });
    }
  }
  return [...last.values()];
}

/**
 * What YK's approval does with a surface, under its name in the question: core's word alone
 * (`drops`), its answer only saying why. Null where there is nothing to say.
 */
export function outcomeText(
  outcome: Pick<NewsSurfaceOutcome, 'answer' | 'drops'>,
  request?: Pick<NewsSurfaceRequest, 'state' | 'note'>,
): string | null {
  if (!outcome.drops) return outcome.answer === 'accepted' ? 'Site kabul etti.' : null;
  switch (outcome.answer) {
    case 'waiting':
      return 'Siteden yanıt bekleniyor. Şimdi onaylarsan burada yayımlanmaz.';
    case 'declined': {
      // Its own full stop would stand before the bracket's end
      const reason = request ? siteRequestReason(request)?.replace(/([^.])\.$/, '$1') : null;
      return `Site geri çevirdi${reason ? ` (${reason})` : ''}. Onaylarsan burada yayımlanmaz.`;
    }
    case 'not_asked':
      return 'Bu siteye sorulmadı. Kabul etmezsen burada yayımlanmaz.';
    default:
      return 'Bu site artık haber alamıyor, burada yayımlanmaz.';
  }
}

/** Whether an approval of these surfaces would leave none: core refuses it. */
export function noneAccepted(
  surfaces: readonly string[],
  outcomes: readonly NewsSurfaceOutcome[] | undefined,
): boolean {
  return (
    surfaces.length > 0 &&
    surfaces.every((key) => outcomes?.some((row) => row.surface === key && row.drops))
  );
}

/** The sites nobody asked that the approval leaves out unless the reader accepts for them. */
export function unaskedSites(version: NewsVersion | null | undefined): string[] {
  return (version?.surfaceOutcomes ?? [])
    .filter((row) => row.answer === 'not_asked' && row.drops && row.canAnswer)
    .map((row) => row.surface);
}

/**
 * What the approval would do with the version's surfaces. core leaves its word out while it cannot
 * read the Teams; a site that was asked and did not accept is left out all the same.
 */
export function saidOutcomes(
  version: Pick<NewsVersion, 'surfaceOutcomes' | 'surfaceRequests'>,
): NewsSurfaceOutcome[] {
  return (
    version.surfaceOutcomes ??
    (version.surfaceRequests ?? [])
      .filter((row) => row.state === 'waiting' || row.state === 'declined')
      .map(({ surface, state }) => ({ surface, answer: state, drops: true, canAnswer: false }))
  );
}

/** core's last word on the surfaces, with the answers given since; one that did not change stays. */
function carriedOutcomes(
  held: NewsSurfaceOutcome[] | undefined,
  requests: readonly NewsSurfaceRequest[] | undefined,
): NewsSurfaceOutcome[] | undefined {
  return held?.map((row) => {
    const state = requests?.find((request) => request.surface === row.surface)?.state;
    return !state || state === row.answer
      ? row
      : { ...row, answer: state, drops: state !== 'accepted' };
  });
}

/** A write's answer with what core said of the sites before, where it says nothing of them now. */
export function keepOutcomes(next: NewsView, held: NewsView): NewsView {
  if (!next.pending || next.pending.surfaceOutcomes || !sameWaiting(held, next)) return next;
  const surfaceOutcomes = carriedOutcomes(
    held.pending?.surfaceOutcomes,
    next.pending.surfaceRequests,
  );
  return surfaceOutcomes ? { ...next, pending: { ...next.pending, surfaceOutcomes } } : next;
}

/** Whether the same version still waits for the same decision. */
export function sameWaiting(
  held: Pick<NewsView, 'pending'>,
  read: Pick<NewsView, 'pending'>,
): boolean {
  return held.pending?.id === read.pending?.id && held.pending?.state === read.pending?.state;
}

/**
 * The record with what its sites answered as `read` says it, and nothing else of it: what is
 * being typed beside it stays. `moved` takes the whole version waiting, when it is another one.
 */
export function withSites(view: NewsView, read: NewsView, { moved = false } = {}): NewsView {
  const people = { ...view.people, ...read.people };
  if (moved) return { ...view, pending: read.pending, pendingState: read.pendingState, people };
  if (!view.pending || !read.pending || !sameWaiting(view, read)) return view;
  const { surfaceRequests } = read.pending;
  const surfaceOutcomes =
    read.pending.surfaceOutcomes ?? carriedOutcomes(view.pending.surfaceOutcomes, surfaceRequests);
  return {
    ...view,
    people,
    can: { ...view.can, ...read.can },
    pending: { ...view.pending, surfaceRequests, surfaceOutcomes },
  };
}

/** The record with a site's answer just given, until core is read again. */
export function withAnswer(view: NewsView, answer: NewsSiteRequest): NewsView {
  const pending = view.pending;
  if (!pending || pending.id !== answer.versionId) return view;
  const surface = answer.site.key;
  const { state, askedAt, decidedBy, decidedAt, note } = answer;
  const request: NewsSurfaceRequest = { surface, state, askedAt, decidedBy, decidedAt, note };
  const requests = pending.surfaceRequests ?? [];
  const surfaceRequests = requests.some((row) => row.surface === surface)
    ? requests.map((row) => (row.surface === surface ? { ...row, ...request } : row))
    : [...requests, request];
  const surfaceOutcomes = carriedOutcomes(pending.surfaceOutcomes, surfaceRequests);
  return { ...view, pending: { ...pending, surfaceRequests, surfaceOutcomes } };
}

/** What core's `news_surfaces_dropped` says, with the sites' names where its detail has the keys. */
export function droppedSitesText(
  warning: { count?: number; detail?: string },
  asked: readonly string[],
  surfaceName: (key: string) => string,
): string {
  const words = new Set((warning.detail ?? '').split(/[\s,]+/));
  const names = asked.filter((key) => words.has(key)).map(surfaceName);
  return names.length
    ? `Kabul edilmediği için şu ${names.length > 1 ? 'sitelerde' : 'sitede'} yayımlanmaz: ${names.join(', ')}`
    : `Kabul etmeyen ${warning.count ?? ''} site çıkarıldı`.replace(/\s+/g, ' ');
}

/** Whether a Team's News asks another Team's Leaders for the site: not its own, and not YK's News. */
export function asksSite(
  key: string,
  news: Pick<NewsCapabilities, 'requestableSurfaces' | 'writableTeams' | 'canManage'>,
  ownerTeamId: string | null | undefined,
): boolean {
  // news:manage targets every site without asking
  if (news.canManage || !news.requestableSurfaces?.some((site) => site.key === key)) return false;
  const own = news.writableTeams.find((team) => team.id === ownerTeamId)?.surfaces;
  return Boolean(own && !own.includes(key));
}

/** The editor's surfaces: those the person may target, then the other Teams' sites. */
export function surfaceOptions(
  news: Pick<NewsCapabilities, 'surfaces' | 'requestableSurfaces'>,
): NewsSurface[] {
  const own = news.surfaces ?? [];
  return [
    ...own,
    ...(news.requestableSurfaces ?? []).filter((site) => !own.some((row) => row.key === site.key)),
  ];
}
