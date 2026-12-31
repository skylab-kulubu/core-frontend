import { ProblemError } from '@/lib/api/core';
import { GROUP_TEXTS, groupTextBadCharacters, groupTextTooLong } from '@/lib/group-attrs';
import { mediaPurposeLabel, mediaRoleName } from '@/lib/media-purposes';
import { rolePlacementMessage } from '@/lib/role-placement';
import { passwordPolicyMessage } from '@/lib/user-account';

const KIB = 1024;
const MIB = 1024 * KIB;
const GIB = 1024 * MIB;

function oneDecimal(value: number): string {
  return String(Math.round(value * 10) / 10).replace('.', ',');
}

function formatBytes(bytes: number): string {
  if (bytes >= GIB) return `${oneDecimal(bytes / GIB)} GB`;
  if (bytes < MIB) return `${Math.max(1, Math.round(bytes / KIB))} KB`;
  return `${oneDecimal(bytes / MIB)} MB`;
}

/** A pixel count in Turkish: `50 milyon piksel`, `12,5 milyon piksel`, `800.000 piksel`. */
function formatPixels(pixels: number): string {
  if (pixels >= 1_000_000) return `${oneDecimal(pixels / 1_000_000)} milyon piksel`;
  return `${pixels.toLocaleString('tr-TR')} piksel`;
}

/** Short names for the types the purposes superadmin uploads accept. */
const TYPE_NAMES: Record<string, string> = {
  'image/jpeg': 'JPEG',
  'image/png': 'PNG',
  'image/webp': 'WebP',
  'image/gif': 'GIF',
};

function typeNames(value: unknown): string {
  const types = Array.isArray(value) ? value.filter((row) => typeof row === 'string') : [];
  return types.map((type) => TYPE_NAMES[type] ?? type).join(', ');
}

/** A wait in Turkish, rounded up: `45 saniye`, `4 dakika`, `1 saat 30 dakika`. */
function formatWait(seconds: number): string {
  const total = Math.max(1, Math.ceil(seconds));
  if (total < 60) return `${total} saniye`;
  const minutes = Math.ceil(total / 60);
  if (minutes < 60) return `${minutes} dakika`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours} saat ${rest} dakika` : `${hours} saat`;
}

const LOCATIVE: Record<string, string> = { saniye: 'saniyede', dakika: 'dakikada', saat: 'saatte' };

function within(seconds: number): string {
  const words = formatWait(seconds).split(' ');
  const last = words.pop() ?? '';
  return [...words, LOCATIVE[last] ?? last].join(' ');
}

/**
 * The most core takes in one request (its single-step upload ceiling); above
 * it the HTTP server refuses the body with a bare 413, or drops the
 * connection, before any purpose is read.
 */
export const SINGLE_STEP_MAX_BYTES = 20 * MIB;

const SINGLE_STEP_TOO_LARGE = `Dosya çok büyük: sunucu tek seferde en fazla ${formatBytes(SINGLE_STEP_MAX_BYTES)} kabul ediyor.`;

/**
 * Whether core refused an upload for the file itself (too large, wrong type),
 * so the next file of a batch may still fit. Any 413 counts, with or without
 * a code.
 */
export function isPerFileRefusal(error: unknown): boolean {
  if (!(error instanceof ProblemError)) return false;
  return error.status === 413 || error.code === 'media_type_not_allowed';
}

/** How long core asked to wait before the next upload, from a `media_rate_limited` refusal. */
export function uploadRetryAfterSeconds(error: unknown): number | undefined {
  if (!(error instanceof ProblemError) || error.code !== 'media_rate_limited') return undefined;
  const seconds = Number(error.fields.retryAfterSeconds);
  return Number.isFinite(seconds) && seconds >= 0 ? seconds : undefined;
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function purposeOf(error: ProblemError): string {
  return mediaPurposeLabel(text(error.fields.purpose)) || 'bu alan';
}

/** Turkish sentences for core codes the panel meets outside media. */
const CODE_MESSAGES: Record<string, string> = {
  session_closed: 'Bu oturum şu an girişe açık değil.',
  event_managed: 'Bu kısa link bir etkinliğe ait; etkinliğin sayfasından değiştir.',
  managed: 'Bu kısa link sistem tarafından yönetiliyor; buradan değiştirilemez.',
  // Event status (ADR 0066): certificates, competitors and event writes refuse with these
  event_not_published: 'Etkinlik henüz yayımlanmadı.',
  event_cancelled: 'Etkinlik iptal edilmiş.',
  event_has_tickets: 'Etkinliğin kaydı var; taslağa alınamaz.',
  event_has_competitors: 'Etkinliğin yarışmacısı var; taslağa alınamaz.',
  event_ended: 'Etkinlik bitmiş; iptal edilemez.',
  event_not_draft: 'Yalnız taslak etkinlik silinir.',
  event_archived: 'Etkinlik arşivlenmiş.',
  event_not_cancelled: 'Etkinlik iptal edilmemiş.',
  registration_closed: 'Etkinliğin kayıtları kapalı.',
  // Saving an event (core docs/event-updates.md)
  event_changed: 'Etkinlik bu sırada değişti. Yeniden kaydet.',
  event_dates_invalid: 'Bitiş, başlangıçtan önce olamaz.',
  // An Event's place (core docs/event-location.md): a half point, one off the globe, a control character
  event_location_invalid: 'Konum geçersiz: noktayı ve açık adresi denetle.',
  // The external registration link and the attendee import (core docs/attendee-import.md)
  external_registration_url_invalid:
    'Dış kayıt bağlantısı https:// ile başlayan tam bir adres olmalı.',
  import_empty: 'Listede satır yok.',
  import_no_email_column: 'Listede e-posta sütunu bulunamadı. Başlığa "E-posta" yaz.',
  import_ambiguous_email_column: 'Birden fazla e-posta sütunu var. Birini silip yeniden yükle.',
  import_unreadable: 'Liste okunamadı. Dosyayı UTF-8 CSV olarak kaydet.',
  import_too_large: "Liste 2 MB'tan büyük.",
  import_too_many_rows: 'Liste 1000 satırdan uzun; böl ve ayrı ayrı içe aktar.',
  // The Event's theme and accent (core docs/event-theme.md)
  event_theme_unknown: 'Bu tema sunucuda yok. Sayfayı yenileyip yeniden seç.',
  event_ticket_accent_color_invalid: 'Vurgu rengi #RRGGBB biçiminde olmalı.',
  // The attendee note (core docs/attendance-mail.md): over 1000 characters or an invisible character
  event_attendee_note_invalid:
    'Katılımcı notu geçersiz: en çok 1000 karakter, görünmez karakter olmasın.',
  // The ticket note (core docs/ticket-note.md): over 500 characters or an invisible character
  event_ticket_note_invalid:
    'Bilet duyurusu en çok 500 karakter olabilir, görünmez karakter içermemeli.',
  // Sending a Ticket again, renewing its link (core docs/ticket-resend.md)
  ticket_notification_off: 'Bilet postası kapalı; bilet gönderilemiyor.',
  ticket_holder_erased: 'Bilet sahibinin hesabı silinmiş; gönderilecek kimse yok.',
  // A Ticket's status (core docs/ticket-cancellation.md): the door and the panel's ticket writes
  ticket_cancelled: 'Bilet iptal edilmiş.',
  ticket_waitlisted: 'Bilet bekleme listesinde.',
  ticket_checked_in: 'Girişi olan bilet iptal edilemez; önce girişi geri al.',
  ticket_in_competition: 'Kişi yarışmada; önce yarışmadan çıkar.',
  ticket_status_unavailable: 'Bilet durumuna şu an ulaşılamıyor; yöneticiye haber ver.',
  event_invalid: 'Etkinlik bilgileri geçersiz; alanları denetleyip tekrar dene.',
  ticket_request_invalid: 'Bilet isteği geçersiz; bilgileri denetleyip tekrar dene.',
  certificate_invalid: 'Sertifika bilgileri geçersiz; alanları denetleyip tekrar dene.',
  ticket_query_required: 'Aramak için e-posta ya da kişi gerekli.',
  request_key_too_long: 'İstek geçersiz; sayfayı yenileyip tekrar dene.',
  user_id_invalid: 'Kişi geçersiz; listeden yeniden seç.',
  // The door: the desk's search, a session's check-in, a scanned SkyPass code
  already_checked_in: 'Bu kişi bu oturuma zaten girmiş.',
  ambiguous_match: 'Birden fazla bilet eşleşti; bilet koduyla dene.',
  door_query_required: 'Ad, e-posta ya da bilet kodu yaz.',
  door_target_invalid: 'Kişi geçersiz; listeden yeniden seç.',
  session_not_in_event: 'Bu bilet oturumun etkinliğine ait değil.',
  skypass_qr_expired: 'SkyPass kodunun süresi dolmuş; karttaki yeni kodu okut.',
  skypass_wallet_code_used: 'Bu SkyPass kodu kullanılmış; bir dakika içinde çıkan yeni kodu okut.',
  skypass_apple_pass_revoked: 'Bu kart iptal edilmiş; kişiden SkyApp’teki QR’ı açmasını iste.',
  // Deciding an access request (core docs/access-requests.md)
  access_request_own: 'Kendi talebine karar veremezsin.',
  access_request_closed: 'Bu talep sonuçlanmış.',
  access_request_void: 'Bu talep artık geçerli değil.',
  access_request_unavailable: 'Talepler şu an okunamıyor. Biraz sonra tekrar dene.',
  // The access reviews (core docs/access-reviews.md)
  self_review: 'Kendi üyeliğine karar veremezsin.',
  review_not_open: 'Dönem henüz açılmadı.',
  review_closed: 'Dönem kapandı; artık karar alınmıyor.',
  review_running: 'Kapanmamış bir dönem var.',
  review_period: 'Dönem 3–60 gün sürer ve en çok 30 gün sonra başlar.',
  review_trial: 'Bu dönem deneme; kararlar uygulanmaz.',
  review_busy: 'Kararlar şu an uygulanıyor. Biraz sonra tekrar dene.',
  // Deleting a season people paid a membership for
  season_has_memberships: 'Bu yılda üyelik kaydı var; silinemez.',
  // Inviting to a Team by e-mail (core docs/team-invitations.md)
  invitation_target: 'Bu gruba e-postayla davet gönderilmez; kişiyi Üye ekle ile ekle.',
  invitation_email: 'Bu adrese davet gönderilmez; kişinin kendi adresini yaz.',
  invitation_team_full: 'Ekipte bekleyen davet sınırı dolu (50).',
  invitation_closed: 'Bu davet bitmiş.',
  invitation_rate: 'Davet sınırı dolu; daha sonra tekrar dene.',
  invitation_unavailable: 'Davetler şu an okunamıyor. Biraz sonra tekrar dene.',
  audit_unavailable: 'İşlem kaydı açılamadı; değişiklik yapılmadı. Biraz sonra tekrar dene.',
  // A message to an Event's Ticket holders (core docs/event-messages.md); see event-messages.ts
  event_message_invalid: 'Mesaj geçersiz; başlığı ve metni denetle.',
  event_message_statement_required: 'Mesajın yalnız bu etkinlikle ilgili olduğunu işaretle.',
  event_message_no_recipients: 'Seçtiğin listede mesaj gidecek kimse yok.',
  event_message_already_sending: 'Geri alma süresi doldu; mesaj gönderiliyor.',
  event_message_rate_limited:
    'Bu etkinlikte 24 saatte en çok 5 mesaj gönderilir. Daha sonra tekrar dene.',
  event_message_directory_unavailable: 'Alıcılar şu an okunamıyor. Biraz sonra tekrar dene.',
  // The app's problem reports (core docs/problem-reports.md); see problem-reports.ts
  problem_report_invalid: 'Gönderilen bilgiler geçersiz; alanları denetle.',
  problem_report_app_unknown: 'Bu uygulama sorun bildirimi almıyor.',
  problem_report_forbidden: 'Bu bildirim için yetkin yok.',
  problem_report_not_found: 'Bildirim bulunamadı; silinmiş olabilir.',
  problem_report_changed: 'Bildirim bu arada değişti. Güncel hâline bakıp yeniden kaydet.',
  problem_report_unavailable: 'Bildirimler şu an okunamıyor. Biraz sonra tekrar dene.',
  // Kapıda kayıt (the door's walk-in): the three fields, a full event, too many at once
  guest_fields_required: 'Ad, soyad ve e-posta gerekli.',
  event_full: 'Kontenjan dolu.',
  phone_invalid: 'Telefon geçersiz.',
  grade_invalid: 'Sınıf geçersiz.',
  university_too_long: 'Üniversite en çok 200 karakter.',
  department_too_long: 'Bölüm en çok 200 karakter.',
  // An upload, the ticket image, a raffle's member list
  media_name_invalid: 'Dosya adında geçersiz karakter var; dosyayı yeniden adlandırıp yükle.',
  media_busy: 'Sunucu şu an başka görselleri işliyor; biraz sonra tekrar yükle.',
  media_link_invalid: 'Dosya bağlantısı geçersiz; yeniden dene.',
  media_link_expired: 'Dosya bağlantısının süresi doldu; yeniden dene.',
  private_media_unavailable: 'Dosya deposuna şu an ulaşılamıyor; biraz sonra tekrar dene.',
  ticket_image_invalid:
    'Bilet görseli geçersiz: görseli yeniden seç, seçili alan görselin içinde kalsın.',
  raffle_directory_unavailable: 'Kişi listesi okunamadı; biraz sonra tekrar dene.',
  // A form is used in one place only (ADR 0069); the named Event: formInUseOf
  form_in_use: 'Bu form başka bir yerde kullanılıyor; başka bir form seç.',
  // Linking a form the person is not on the team of in Forms (core docs/form-respondents.md)
  forms_access_denied: 'Bu forma erişimin yok.',
  forms_unavailable: 'Forms yanıt vermedi. Biraz sonra dene.',
  feedback_form_missing: 'Geri bildirim formu bağlı değil.',
  // An Event's create, edit, copy and list (core docs/problem-codes.md)
  event_status_invalid: 'Yeni etkinlik yalnız taslak ya da yayında oluşturulur.',
  feedback_mode_invalid: 'Geri bildirim seçimi geçersiz; listeden yeniden seç.',
  entry_mode_invalid: 'Kapı düzeni geçersiz; listeden yeniden seç.',
  copy_fields_required: 'Ad ve başlangıç gerekli.',
  door_staff_invalid: 'Bir kapı görevlisinin etkin hesabı yok; onu kaldırıp yeniden kaydet.',
  event_list_filter_invalid: 'Etkinlik filtresi geçersiz; filtreleri temizleyip tekrar dene.',
  // The Event's mail list on SkyNotify
  no_mail_recipients: 'E-posta gönderilecek alıcı yok.',
  mail_unavailable: 'E-posta gönderimi şu an kullanılamıyor; yöneticiye haber ver.',
  mail_upstream_refused:
    'E-posta listesi oluşturulamadı. Biraz sonra tekrar dene; sürerse yöneticiye haber ver.',
  feedback_not_sendable: 'Taslak, iptal edilmiş ya da arşivlenmiş etkinliğin formu gönderilmez.',
  feedback_no_attendees: 'Katılan kimse yok; form gönderilmedi.',
  ytu_managed_field: 'Bu alan YTÜ hesabından geliyor; buradan değiştirilemez.',
  // A person's account from the person card (core docs/user-accounts.md)
  own_account: 'Kendi hesabını Hesap merkezinden değiştir.',
  privileged_target: 'Yönetim üyesinin hesabını yalnız ADMIN değiştirir.',
  service_account: 'Servis hesabı buradan değiştirilmez.',
  account_not_active: 'Hesap silinmiş ya da siliniyor.',
  school_domain: 'Okul adresi buradan eklenmez; YTÜ hesabı bağlanınca gelir.',
  // A club address (yildizskylab.com) put, proven or made primary, or a mail to a club Primary
  club_domain:
    'Kulüp adresi kişisel ya da birincil e-posta olamaz; okul ya da kişisel adresi birincil yap.',
  email_invalid: 'E-posta adresi geçerli değil.',
  email_taken: 'Bu adres başka bir hesapta.',
  email_not_verified: 'Önce kişisel adresi onayla.',
  no_address: 'Bu adres hesapta yok.',
  no_email: 'Hesapta e-posta adresi yok.',
  unknown_required_action: 'Bu eylem seçilemez.',
  credential_not_found: 'Kimlik bilgisi bulunamadı; sayfayı yenile.',
  provider_not_found: 'Bağlantı bulunamadı; sayfayı yenile.',
  mail_not_sent: 'E-posta gönderilemedi. Biraz sonra tekrar dene.',
  resend_too_soon: 'Herkese yeniden gönderme 10 dakikada bir yapılabilir.',
  // Certificates: issue, finalize, mail (core docs/problem-codes.md)
  ticket_id_required: 'Sertifika verilecek kişiyi seç.',
  ticket_invalid: 'Bu bilete sertifika verilemez; sayfayı yenileyip kişiyi yeniden seç.',
  attendance_rule_required: 'Önce sertifika kuralını seç; kural "Yok" iken sertifika üretilmez.',
  resend_scope_invalid: 'Kimlere yeniden gönderileceği seçilmedi; sayfayı yenileyip tekrar dene.',
  certificate_mail_unavailable: 'Sertifika postası şu an gönderilemiyor; yöneticiye haber ver.',
  certificate_queue_unavailable: 'Sertifika üretimi şu an kullanılamıyor; yöneticiye haber ver.',
  certificate_templates_unavailable:
    'Sertifika şablonları şu an kullanılamıyor; yöneticiye haber ver.',
  certificate_fonts_unavailable:
    'Sertifika yazı tipleri şu an kullanılamıyor; yöneticiye haber ver.',
  // Choosing a certificate template for an Event, a team or the club
  template_from_invalid: 'Başlangıç şablonu geçersiz; listeden yeniden seç.',
  template_id_required: 'Şablon seç.',
  template_binding_invalid: 'Bu şablon burada kullanılamaz; başka bir şablon seç.',
  template_award_title_missing:
    'Bu şablonda "Ödül adı" katmanı yok. Şablona ekleyip yayınla ya da başka bir şablon seç.',
  binding_scope_invalid: 'Şablon buraya atanamaz; sayfayı yenileyip yeniden dene.',
  binding_scope_key_invalid: 'Şablonun atanacağı yer geçersiz; sayfayı yenileyip yeniden seç.',
  // Competitions and competitors (core docs/problem-codes.md); a board words its own refusals
  competition_status: 'Yarışmanın durumu buna izin vermiyor; sayfayı yenile.',
  competition_conflict: 'Yarışma bu arada değişti; sayfayı yenileyip tekrar dene.',
  stage_changed: 'Yarışmanın ayarları bu arada değişti; sayfayı yenileyip tekrar dene.',
  stage_overlap: 'Bir aşama, öncekinin bitişinden önce başlayamaz; tarihleri denetle.',
  stage_advanced: 'Bu aşamada geçiş var; önce geçişi geri al.',
  stage_has_weight: 'Bu aşama birleşik sonuçta sayılıyor; önce ağırlığını sıfırla.',
  stage_not_found: 'Aşama bulunamadı; sayfayı yenile.',
  first_stage: 'İlk aşama arşivlenmez.',
  no_next_stage: 'Bu son aşama; önce yeni bir aşama ekle.',
  nobody_advances: 'Bu kurala uyan kimse yok.',
  advance_changed: 'Sıralama bu arada değişti; sayfayı yenileyip yeniden dene.',
  last_stage_empty: 'Son aşamaya henüz kimse geçmedi; önce geçiş yap.',
  score_changed: 'Bu arada başka biri puanı değiştirdi; sayfayı yenile.',
  result_changed: 'Sonuç bu arada değişti; önizlemeyi yenileyip yeniden dene.',
  nothing_to_publish: 'İlan edilecek değişiklik yok.',
  ticket_taken: 'Seçilenlerden biri zaten katılımcı; sayfayı yenileyip yeniden seç.',
  entrant_mode: 'Yarışmanın katılım biçimi buna izin vermiyor; sayfayı yenile.',
  entrants_exist: 'Yarışmaya katılımcı eklenmiş; katılım biçimi artık değişmez.',
  team_name_taken: 'Bu yarışmada aynı adda bir takım var; başka bir ad yaz.',
  team_import_refused: 'Listede hatalı satırlar var; hiçbir takım eklenmedi.',
  // An import of external results; what it words otherwise is in result-import.ts
  file_required: 'Önce dosyayı seç.',
  file_unreadable: 'Dosya okunamadı. CSV dosyasını UTF-8 olarak kaydedip yeniden yükle.',
  import_refused: 'Yarışma bu arada değişti; hiçbir sonuç yazılmadı. Yeni önizlemeye bak.',
  import_changed: 'Yarışma bu arada değişti; hiçbir sonuç yazılmadı. Yeni önizlemeye bak.',
  nothing_to_import: 'Yazılacak yeni sonuç yok.',
  import_not_found: 'Bu aktarma bulunamadı; sayfayı yenile.',
  import_reverted: 'Bu aktarma zaten geri alınmış; liste yenilendi.',
  import_too_many_columns: 'Dosyada çok fazla sütun var (en çok 100). Gerekmeyenleri sil.',
  competes_here:
    'Bu yarışmaya katıldığın için gizli tutulan puanları ilk ilandan önce göremezsin. Bunu başka bir yönetici yapar.',
  judges_here: 'Jüri olarak puanlamadığın teslimler var. Önce onları puanla, sonra yeniden dene.',
  judge_assigned: 'Bu kişi zaten jüride; sayfayı yenile.',
  judge_not_found: 'Bu kişi artık jüride değil; sayfayı yenile.',
  judging_ended: 'Etkinlik biteli 30 günü geçti; artık jüri eklenemez.',
  staff_assigned: 'Bu kişi zaten görevli; sayfayı yenile.',
  staff_expired: 'Etkinlik biteli 30 günü geçti; artık görevli eklenemez.',
  staff_not_found: 'Bu kişi artık görevli değil; sayfayı yenile.',
  award_not_found: 'Ödül silinmiş ya da arşivlenmiş; sayfayı yenile.',
  award_published: 'Ödül ilan edilmiş bir sonuçta var; silinmez, arşivle.',
  award_not_granted: 'Son ilan edilen sürüm bu ödülü bu kişiye vermiyor; sertifika verilmez.',
  certificate_replaced: 'Sertifikanın yenisi zaten verilmiş; sayfayı yenile.',
  result_outdated: 'Bu arada yeni bir sürüm ilan edilmiş; sayfayı yenileyip yeniden dene.',
  // Series: the standing tables of a Team's Competitions
  series_owner_mismatch:
    'Bu etkinlik serinin ekibinin ya da alt ekiplerinin değil; başka bir seri seç.',
  series_not_found: 'Seri artık yok ya da arşivde; başka bir seri seç.',
  series_changed: 'Seri bu arada değişti; sayfayı yenileyip tekrar dene.',
  period_not_found: 'Bu dönem artık yok; başka bir dönem seç.',
  own_entrant: 'Kendi puanını yazamazsın; başka bir yönetici yazar.',
  own_competitor: 'Kendi puanını yazamazsın; başka bir yönetici yazar.',
  reason_required: 'Neden gerekli.',
  invalid_points: 'Puan en çok üç ondalıklı bir sayı olmalı.',
  missing_field: 'Katılımcı ve puan gerekli.',
  unknown_entrant: 'Bu kişi artık yarışmanın katılımcısı değil; sayfayı yenile.',
  unknown_stage: 'Yarışmanın bu aşaması bulunamadı; sayfayı yenile.',
  competitor_exists:
    'Bu kişinin zaten yarışmacı kaydı var; "Eski yarışmacı kayıtları" listesinden aç. Listede yoksa silinmiştir; yöneticiye haber ver.',
  // Certificate templates: saving, preview, publish (core docs/certificate-template-errors.md)
  template_name_invalid: 'Şablon adı gerekli (en çok 160 karakter).',
  template_source_invalid: 'Kaynak bağlantısı geçerli bir http(s) adresi olmalı.',
  layout_size_invalid: 'Sayfa boyutu her kenarda 300–4000 px olmalı.',
  layout_orientation_invalid: 'Sayfa yönü yatay ya da dikey olmalı.',
  layout_color_invalid: 'Bir renk geçerli değil.',
  layout_element_count: 'Tasarımda 1–100 katman olmalı.',
  layout_element_id_invalid: 'Bir katmanın kimliği bozuk; katmanı silip yeniden ekle.',
  layout_element_kind_unknown: 'Tasarımda tanınmayan bir katman var.',
  layout_element_out_of_bounds: 'Bir katman sayfanın dışına taşıyor.',
  layout_element_style_invalid: 'Bir katmanın yazı ya da kenar ayarı sınır dışında.',
  layout_text_too_long: 'Bir metin 4000 karakterden uzun.',
  layout_image_missing: 'Bir görsel katmanının dosyası yok.',
  layout_recipient_name_missing: 'Katılımcı adı katmanı gerekli.',
  layout_not_verifiable: "Doğrulama QR'ı ya da sertifika kodundan biri gerekli.",
  layout_background_placement_invalid: 'Arka plan yerleşimi geçerli değil.',
  background_size_unknown: 'Arka plan görselinin boyutu okunamadı.',
  co_organizer_person_dates: 'Ortak kişi olarak etkinliğin bitişini ileri alamazsın.',
  template_event_scoped: 'Etkinliğe özel şablon yalnız kendi etkinliğinde kullanılır.',
  template_event_exists: 'Bu etkinliğin zaten kendi şablonu var.',
  asset_empty: 'Arka plan ya da görsel dosyası boş; yeniden yükle.',
  asset_too_large: 'Görseller çok büyük (tek görsel 20 MB, toplam 50 MB).',
  asset_type_unsupported:
    'Dosya türü desteklenmiyor: görseller PNG, JPEG, WebP ya da SVG olmalı; arka plan PDF de olabilir.',
  asset_storage_unavailable: 'Dosya deposuna şu an ulaşılamıyor; biraz sonra tekrar dene.',
  background_pdf_unreadable: "PDF arka plan okunamadı; PDF'i yeniden dışa aktar ya da PNG yükle.",
  background_pdf_too_large: "PDF arka plan 20 MB'tan büyük.",
  background_pdf_pages: 'PDF arka plan tek sayfa olmalı.',
  background_pdf_encrypted: 'PDF parolalı ya da şifreli; parolasız dışa aktarıp yeniden yükle.',
  background_pdf_no_text:
    "PDF'te düzenlenebilir metin yok: yazılar eğriye çevrilmiş ya da sayfa bir görsel.",
  background_text_selection_empty:
    'Dönüştürülecek metin seçilmedi ya da seçilenler artık dönüştürülemiyor; listeyi yeniden aç.',
  background_text_strip_failed: "Seçilen metinler PDF'ten silinemedi; PDF değişmedi.",
  // Certificate fonts (core docs/certificate-fonts.md)
  font_unreadable: 'Dosya okunamadı: TTF, OTF ya da WOFF2 bir yazı tipi olmalı.',
  font_too_large: "Yazı tipi 10 MB'tan büyük.",
  font_unsupported:
    'Değişken yazı tipi ya da koleksiyon (TTC) yüklenmez; tek bir kalınlığın dosyasını yükle.',
  font_embedding_restricted: 'Bu yazı tipinin lisansı gömmeye izin vermiyor.',
  font_exists: 'Bu ekipte bu aile, kalınlık ve stilde bir yazı tipi zaten var.',
  layout_font_out_of_scope:
    'Bir katmanın yazı tipi bu şablonun ekibine ya da kulübe ait değil ya da arşivlenmiş; başka yazı tipi seç.',
  pdf_tools_unavailable: 'PDF araçlarına şu an ulaşılamıyor; biraz sonra tekrar dene.',
  renderer_unavailable: 'PDF oluşturucu kapalı; biraz sonra tekrar dene.',
  render_failed: 'PDF oluşturulamadı; sürerse yöneticiye haber ver.',
  name_invalid: 'Ad ya da soyad kabul edilmedi; izin verilmeyen bir karakter içeriyor olabilir.',
  account_invalid: 'Hesap bilgisi kabul edilmedi.',
  // Group name refusals (core teamcode)
  invalid_name:
    'Grup adı 2-24 karakter olmalı: büyük harfle başlar, yalnız büyük harf (A-Z), rakam ve tire içerir (ör. WEBLAB, AI-LAB).',
  reserved_name: 'Bu grup adı ayrılmış; başka bir ad seç.',
  // A Team core could not check because Keycloak's Groups could not be read (core owner teams)
  directory_unavailable: 'Ekip listesi okunamadı; biraz sonra tekrar dene.',
  // Every Team side by side (core docs/team-workspace.md)
  club_overview_timeout: 'Ekipler zamanında sayılamadı; biraz sonra tekrar dene.',
  area_invalid: 'Bu alan artık yok; listeden yeniden seç.',
  name_taken: 'Bu ad başka bir grupta ya da kayıtta kullanılıyor; başka bir ad seç.',
  privileged_root: 'Bu grubun adı değiştirilemez: üyelerinin yönetim yetkisi değişirdi.',
  // Role rules (core rol-temizligi 06): access comes through Groups only
  direct_role_not_allowed:
    'Kişiye doğrudan rol verilmez; kişiyi rolü taşıyan gruba ekle (Roller altındaki rol grubu, ekibin lider grubu ya da yönetim kökü).',
  keycloak_admin_role: 'Bu rol hesap sisteminin yönetim yetkisini taşıyor; panelden verilmez.',
  keycloak_admin_group:
    'Bu grup (ya da üstündeki bir grup) hesap sisteminin yönetim yetkisini taşıyor; üyeliği panelden değişmez.',
  // KVKK md. 11 register (core docs/subject-requests.md)
  received_on_invalid: 'Başvuru tarihi geçerli bir gün olmalı ve bugünden sonra olamaz.',
  channel_invalid: 'Kanal seç.',
  requester_name_invalid: 'Ad soyad gerekli (en çok 200 karakter).',
  requester_contact_invalid: 'Cevabın gideceği adres gerekli (en çok 320 karakter).',
  user_invalid:
    'Hesap kimliği geçerli değil: Kullanıcılar ekranındaki kimliği olduğu gibi yapıştır.',
  user_unknown: 'Bu kimlikte bir hesap yok.',
  request_types_invalid: 'En az bir talep türü seç.',
  status_invalid: 'Durum seç.',
  answered_on_required: 'Sonuçlanan başvuruda cevap tarihi gerekli.',
  answered_on_invalid:
    'Cevap tarihi başvurudan önce ya da bugünden sonra olamaz; açık başvuruda boş kalır.',
  answer_summary_invalid: 'Cevap özeti en çok 2000 karakter.',
  responder_invalid: 'Yanıtlayan en çok 100 karakter.',
  subject_request_changed:
    'Başvuru sen açtıktan sonra başkası tarafından değiştirildi. Çekmeceyi kapatıp yeniden aç, sonra tekrar kaydet.',
};

/**
 * Where a form core refused with `409 form_in_use` is (ADR 0069):
 * the form, and the current Event that holds it when the reader
 * may see that Event. core leaves the Event out for another team's draft and
 * for the Event's own other slot.
 */
export type FormInUse = { formId: string; event?: { id: string; name: string } };

export function formInUseOf(error: unknown): FormInUse | null {
  if (!(error instanceof ProblemError) || error.code !== 'form_in_use') return null;
  const formId = text(error.fields.formId);
  if (!formId) return null;
  const holder = error.fields.event as Record<string, unknown> | undefined;
  const id = text(holder?.id);
  const name = text(holder?.name);
  return id && name ? { formId, event: { id, name } } : { formId };
}

/** Whether `url` is the form a form_in_use refusal is about. */
export function isFormInUse(url: string, inUse: FormInUse | null | undefined): boolean {
  return Boolean(inUse && url.trim() && url.toLowerCase().includes(inUse.formId.toLowerCase()));
}

/** Whom core refused as a new door staff (`door_staff_invalid`, core docs/door-staff.md). */
export function refusedDoorStaff(error: unknown): string | undefined {
  if (!(error instanceof ProblemError) || error.code !== 'door_staff_invalid') return undefined;
  const { userId } = error.fields;
  return typeof userId === 'string' ? userId : undefined;
}

/** The Event fields core names in `event_incomplete`. */
const EVENT_FIELD_NAMES: Record<string, string> = {
  name: 'ad',
  location: 'konum',
  startDate: 'başlangıç tarihi',
};

/**
 * Bringing back an archived Event that is no draft is event:manage's (core docs/event-drafts.md):
 * there `event_not_draft` is about the restore, not a delete.
 */
export const EVENT_RESTORE_NOT_DRAFT =
  'Yayımlanmış ya da iptal edilmiş etkinliği yalnız YK geri getirir.';

/** A failed restore of an archived Event, in Turkish. */
export function eventRestoreProblemMessage(error: unknown, fallback: string): string {
  if (error instanceof ProblemError && error.code === 'event_not_draft') {
    return EVENT_RESTORE_NOT_DRAFT;
  }
  return coreProblemMessage(error, fallback);
}

/** Why an Event's door takes no entry: `event_closed`'s `reason` (core docs/venue-entry.md). */
const EVENT_CLOSED_REASONS: Record<string, string> = {
  event_not_published: 'Etkinlik henüz yayımlanmadı.',
  event_cancelled: 'Etkinlik iptal edilmiş.',
  event_archived: CODE_MESSAGES.event_archived,
  event_ended: 'Etkinlik bitmiş.',
};

/**
 * The door's sentence for an Event closed to entry: `event_closed` with its `reason`, or a bare
 * `event_archived`. Undefined for any other answer (an older core's 404 for an archived Event
 * among them) and for a reason the panel does not know.
 */
export function eventClosedMessage(error: unknown): string | undefined {
  if (!(error instanceof ProblemError)) return undefined;
  if (error.code === 'event_archived') return EVENT_CLOSED_REASONS.event_archived;
  if (error.code !== 'event_closed') return undefined;
  return EVENT_CLOSED_REASONS[text(error.fields.reason)];
}

/** The sentence for a Group created under a role group (core roleGroupStaysLeaf). */
export const ROLE_GROUP_STAYS_LEAF =
  'Rol grubunun altına grup açılmaz; Roller altındaki rol grupları tek katmandır.';

/** What a rename that moves the Group's roles to a refused place is told before the reason. */
export const RENAME_PLACEMENT_PREFIX =
  'Yeni adla bu gruptaki roller kurala aykırı bir yere düşerdi: ';

/** The kinds of core record `code_in_use` names. */
const RECORD_KINDS: Record<string, string> = {
  event: 'etkinlik',
  certificate: 'sertifika',
  certificate_template: 'sertifika şablonu',
  certificate_template_binding: 'sertifika şablonu eşleşmesi',
  event_co_organizer: 'etkinlik ortak düzenleyeni',
  certificate_font: 'sertifika yazı tipi',
};

/** The kinds of record a `code_in_use` answer lists (`records`), in Turkish. */
export function recordKinds(fields: Record<string, unknown>): string {
  const records = Array.isArray(fields.records) ? fields.records : [];
  return records
    .filter((kind): kind is string => typeof kind === 'string')
    .map((kind) => RECORD_KINDS[kind] ?? kind)
    .join(', ');
}

/**
 * A Turkish sentence for a failed Group create or save. core's
 * `role_placement` means something else on these writes than on a role
 * mapping: on a create, the new Group would sit under a role group; on a
 * rename, the Group's own roles would land where the rule allows none. A
 * rename is refused with `code_in_use` while core's records name the old
 * code. Every other refusal reads as coreProblemMessage.
 */
export function groupWriteProblemMessage(
  error: unknown,
  write: 'create' | 'save',
  fallback: string,
): string {
  if (error instanceof ProblemError && error.code === 'role_placement') {
    if (write === 'create' && error.fields.reason === 'roles_group_not_leaf') {
      return ROLE_GROUP_STAYS_LEAF;
    }
    if (write === 'save')
      return RENAME_PLACEMENT_PREFIX + rolePlacementMessage(error.fields.reason);
  }
  if (write === 'save' && error instanceof ProblemError && error.code === 'code_in_use') {
    const kinds = recordKinds(error.fields);
    return kinds
      ? `Bu grubun koduna bağlı kayıt var (${kinds}); grup kodu değiştirilemez.`
      : 'Bu grubun koduna bağlı kayıt var; grup kodu değiştirilemez.';
  }
  return coreProblemMessage(error, fallback);
}

/** A Group's name, description or other attribute core cannot store, by its label on the page. */
function groupTextMessage(error: ProblemError): string {
  const { field, attribute, reason, max } = error.fields;
  const row = GROUP_TEXTS.find((text) => text.field === field || text.key === attribute);
  const label = row?.label ?? (text(attribute) || 'Alan');
  if (reason === 'invalid_characters') {
    return groupTextBadCharacters(label);
  }
  return Number(max) > 0
    ? groupTextTooLong(label, Number(max))
    : `${label} geçersiz; düzeltip tekrar dene.`;
}

/** Deleting a Group has stricter safeguards than renaming or changing membership. */
export function groupDeleteProblemMessage(error: unknown): string {
  if (error instanceof ProblemError) {
    const messages: Record<string, string> = {
      not_empty: 'Önce grubun üyelerini ve alt gruplarını taşı veya çıkar.',
      code_in_use: 'Bu gruba bağlı kayıtlar var; grup silinemez.',
      group_delete_protected: 'Bu sistem veya rol grubu buradan silinemez.',
      privileged_root: 'Yönetim grupları ve bunların üst veya alt grupları buradan silinemez.',
      protected_group: 'Bu grup veya üst grubu korunan roller taşıyor; buradan silinemez.',
      protection_unverified: 'Grubun rol koruması doğrulanamadı; daha sonra tekrar dene.',
      group_tree_mismatch: 'Grup ağacı doğrulanamadı; yöneticiye haber ver.',
    };
    if (error.code && messages[error.code]) return messages[error.code];
  }
  return coreProblemMessage(error, 'Grup silinemedi');
}

/**
 * A bare 409 on an old competitor record's save, from a core (1.6 and before) that does not say
 * which of several things it means (the person already competes, their account is not active,
 * the event is archived), so the text names what to check.
 */
export const COMPETITOR_CONFLICT = {
  409: 'Yarışmacı kaydedilemedi; kişiyi ve etkinliğin durumunu denetle.',
};

/** The English titles a core 1.6 and before gives these refusals without a code. */
const TITLE_MESSAGES: Record<string, string> = {
  'No mail recipients': CODE_MESSAGES.no_mail_recipients,
  'SkyNotify is not configured': CODE_MESSAGES.mail_unavailable,
};

const SERVER_FAILED = 'Sunucu isteği tamamlayamadı. Biraz sonra tekrar dene.';

/** What a status means for the person in the panel, when core says no more than the status. */
const STATUS_MESSAGES: Record<number, string> = {
  400: 'İstek geçersiz. Girdiklerini denetleyip tekrar dene.',
  401: 'Oturumun sona ermiş. Sayfayı yenileyip yeniden giriş yap.',
  403: 'Bu işlem için yetkin yok.',
  404: 'Kayıt bulunamadı; silinmiş olabilir.',
  409: 'Kayıt şu anki durumunda buna uygun değil ya da aynı bilgilerle başka bir kayıt var.',
  410: 'Kayıt artık yok.',
  422: 'Gönderilen bilgiler geçersiz. Alanları denetleyip tekrar dene.',
  429: 'Çok fazla istek gönderildi. Biraz bekleyip tekrar dene.',
};

/** Whether `fetch` itself failed (offline, DNS, CORS): browsers throw a TypeError with these words. */
function isNetworkFailure(error: unknown): boolean {
  return (
    error instanceof TypeError && /failed to fetch|networkerror|load failed/i.test(error.message)
  );
}

/** What `invalid_id` and `invalid_query` name in `param`; any other name is not said. */
const PARAM_NAMES: Record<string, string> = {
  eventId: 'etkinlik',
  sessionId: 'oturum',
  ticketId: 'bilet',
  userId: 'kişi',
  seasonId: 'yıl',
  raffleId: 'çekiliş',
  mediaId: 'dosya',
  jobId: 'gönderim',
  template: 'şablon',
  status: 'durum',
  season: 'yıl',
  series: 'toplantı serisi',
  scope: 'kapsam',
  from: 'başlangıç',
  to: 'bitiş',
  limit: 'liste uzunluğu',
  lifecycle: 'arşiv',
  drafts: 'taslaklar',
  max: 'önizleme boyutu',
};

function paramName(value: unknown): string {
  const name = PARAM_NAMES[text(value)];
  return name ? ` (${name})` : '';
}

/** The Event fields `field_required` and `field_not_nullable` name, as the panel labels them. */
const EVENT_FIELD_LABELS: Record<string, string> = {
  name: 'Ad',
  location: 'Konum',
  ownerTeam: 'Sahip ekip',
  ranked: 'Sıralamalı',
  registrationClosed: 'Kayıtlar',
  feedbackMode: 'Geri bildirim',
  feedbackAutoSend: 'Etkinlik bitince gönder',
  attendanceAutoFinalize: 'Sertifikaları otomatik gönder',
  waitlistEnabled: 'Bekleme listesi',
  attendanceWelcomeMail: 'Hoş geldin postası',
  attendanceRecordedMail: 'Katılım postası',
  attendanceSummaryMail: 'Gün sonu özeti',
  notifyTicketHolders: 'Bilet sahiplerine bildir',
  formResponsesAutoTicket: 'Otomatik bilet gönder',
  posterId: 'Video kapağı',
};

/** The Team workspace fields `workspace_invalid` names, as the panel labels them. */
const WORKSPACE_FIELD_LABELS: Record<string, string> = {
  title: 'Başlık',
  description: 'Açıklama',
  agenda: 'Gündem',
  startsAt: 'Gün ve saat',
  endsAt: 'Bitiş',
  durationMinutes: 'Süre',
  location: 'Yer',
  onlineUrl: 'Çevrim içi bağlantı',
  weekday: 'Gün',
  startTime: 'Saat',
  startsOn: 'Başlangıç günü',
  endsOn: 'Bitiş günü',
  dueAt: 'Son tarih',
  closeAt: 'Teslim kapanışı',
  submissionType: 'Teslim türü',
  maxScore: 'Puan üst sınırı',
  score: 'Puan',
  comment: 'Yorum',
  body: 'Mesaj',
  note: 'Not',
  text: 'Metin',
  files: 'Dosyalar',
  links: 'Bağlantılar',
};

const RELOAD_AND_SAVE = 'sayfayı yenileyip tekrar kaydet.';

/** Why core refused an Event's certificate rule (certificate_rule_invalid: reason). */
const CERTIFICATE_RULE_REASONS: Record<string, string> = {
  unknown_rule: 'Sertifika kuralı geçersiz; listeden yeniden seç.',
  min_count_too_low: 'Sertifika için en az 1 oturum istenmeli.',
  ratio_read_only: 'Oran kuralı artık seçilemez; "Oturum sayısı" kuralını seç.',
  ratio_out_of_range: "Katılım oranı 0'dan büyük, en çok 1 olmalı.",
};

/** Why core refused a Session's Sayılır and Zorunlu marks (certificate_flags_invalid: reason). */
const CERTIFICATE_FLAGS_REASONS: Record<string, string> = {
  missing_flag: `Bir oturumun Sayılır ya da Zorunlu işareti eksik; ${RELOAD_AND_SAVE}`,
  required_not_counted: 'Zorunlu oturum sayılmalı.',
};

/** Why core refused a Short link (short_url_invalid: reason); the alias has its own hint. */
const SHORT_URL_REASONS: Record<string, string> = {
  url_required: 'Hedef adresi yaz.',
  url_invalid: 'Hedef adres geçersiz; https:// ile başlayan tam adresi yaz.',
};

/** Why core refused the rule's Session list (session_list_invalid: reason). */
const SESSION_LIST_REASONS: Record<string, string> = {
  duplicate_id: `Bir oturum listede iki kez var; ${RELOAD_AND_SAVE}`,
  invalid_session: `Listedeki bir oturum silinmiş ya da başka bir etkinliğe ait; ${RELOAD_AND_SAVE}`,
};

/** What the organizer corrects in a Competition (competition_invalid: reason). */
const COMPETITION_REASONS: Record<string, string> = {
  name_required: 'Ad gerekli.',
  name_too_long: 'Ad en çok 200 karakter olabilir.',
  description_too_long: 'Açıklama en çok 5000 karakter olabilir.',
  reason_too_long: 'Neden en çok 1000 karakter olabilir.',
  team_mode_unavailable: 'Takımlı yarışma henüz açılamıyor; bireysel yarışma oluştur.',
  entrant_mode_invalid: 'Katılım biçimi geçersiz; sayfayı yenileyip tekrar dene.',
  team_size_invalid: 'Üye sayılarını 1 ile 100 arasında yaz; en azı en çoğundan büyük olamaz.',
  entrant_kind_invalid: 'Katılımcı türü geçersiz; sayfayı yenileyip tekrar dene.',
  team_name_required: 'Takımın adını yaz.',
  team_name_too_long: 'Takım adı en çok 100 karakter olabilir.',
  team_name_invalid: 'Takım adında geçersiz bir karakter var; adı yeniden yaz.',
  team_empty: 'Takımda en az bir kişi kalmalı. Son üyeyi çıkarmak için önce takımı yarışmadan çek.',
  entrant_not_team: 'Bu katılımcı takım değil; sayfayı yenile.',
  ticket_not_member: 'Çıkarılacak kişi artık bu takımda değil; sayfayı yenile.',
  import_columns_missing:
    'Listede takım ve e-posta sütunu bulunamadı. İlk satıra "Takım;E-posta" yaz.',
  import_format_unknown: 'Dosya biçimi geçersiz; listeden yeniden seç.',
  import_format_stage: 'Bu biçim aşamanın puanlama yöntemine uymuyor.',
  import_result_columns_missing: 'Dosyada gereken sütunlar yok. İlk satıra sütun adlarını yaz.',
  import_columns_ambiguous:
    'Aynı bilgi için birden çok sütun var (ör. "puan" ve "toplam"). Birini sil.',
  import_mapping_required: 'Codeforces için eşleme listesi gerekir.',
  import_mapping_invalid:
    'Eşleme listesi okunamadı. Her satırda bir hesap ve bir yarışmacı olmalı; aynı hesap iki kez geçmemeli.',
  ticket_list_empty: 'Önce kişi seç.',
  too_many_tickets: 'Tek seferde en çok 500 kişi eklenir; bölerek ekle.',
  ticket_id_required: 'Seçim geçersiz; sayfayı yenileyip kişileri yeniden seç.',
  duplicate_ticket: 'Aynı kişi iki kez seçilmiş; sayfayı yenileyip yeniden seç.',
  ticket_invalid:
    'Seçilenlerden birinin bu etkinlikte geçerli bileti yok; sayfayı yenileyip yeniden seç.',
  too_many_flags: 'Bir görevde en çok 10 bayrak olur.',
  flag_type_invalid: 'Bayrak türü geçersiz; sayfayı yenileyip tekrar dene.',
  flag_invalid: 'Bayrak boş olamaz, en çok 500 karakter olur.',
  flag_pattern_invalid:
    'Düzenli ifade okunamadı, boş metne de uyuyor ya da tekrarları açılınca 1.000 karakteri geçiyor. RE2 kurallarına göre düzelt.',
  too_many_hints: 'Bir görevde en çok 10 ipucu olur.',
  hint_invalid: 'İpucunun metni en çok 2.000 karakter, bedeli 0 ile 1.000.000 arasında olur.',
  stage_not_manual: 'Bu aşamaya elle puan yazılmaz.',
  too_many_scores: 'Tek seferde en çok 500 puan yazılır; bölerek yaz.',
  strategy_unknown: 'Puanlama yöntemi geçersiz; listeden yeniden seç.',
  stage_config_invalid: 'Puanlama ayarları geçersiz; alanları denetle.',
  stage_dates_invalid: 'Bitiş, başlangıçtan sonra olmalı.',
  stage_start_required: 'Bu kural süreyi başlangıçtan sayar; başlangıç zamanını yaz.',
  stage_dates_exclude_verdicts:
    'Bu saatlerin dışında kalan gönderimler var. Saatleri onları kapsayacak biçimde yaz ya da önce o gönderimleri geri al.',
  stage_visibility_unknown: 'Bu seçim geçersiz; sayfayı yenileyip yeniden seç.',
  stage_visibility_judged: 'Jüriyle puanlanan aşamanın tablosu ilana kadar gizli kalır.',
  stage_freeze_required: 'Donma anını yaz.',
  stage_freeze_invalid: 'Tablonun donma anı yarışmanın başlangıcı ile bitişi arasında olmalı.',
  too_many_stages: 'Bir yarışmada en çok 10 aşama olabilir.',
  composite_kind_invalid: 'Bu kural sunucuda yok; sayfayı yenileyip yeniden seç.',
  composite_needs_stages: 'Yarışmada tek aşama kaldı; sayfayı yenile.',
  normalization_invalid: 'Puanların nasıl sayılacağını yeniden seç.',
  normalization_required: 'Aşamalar farklı kurallarla puanlanıyor; puanları olduğu gibi toplanmaz.',
  stage_weights_invalid: 'Ağırlıkların toplamı 100 olmalı.',
  submission_window_invalid: 'Son teslim, başlangıçtan sonra olmalı.',
  submission_takes_nothing: 'Bağlantı ya da dosya seç.',
  submission_max_files_invalid: 'Dosya sayısını 1 ile 10 arasında yaz.',
  submission_max_file_size_invalid: 'Dosya boyutunu 1 ile 50 MB arasında yaz.',
  submission_file_types_invalid: 'En az bir dosya türü seç.',
  submission_empty: 'Bağlantı ya da dosya ekle.',
  submission_too_many_links: 'En çok 5 bağlantı eklenir.',
  submission_link_invalid: 'Bağlantı https:// ile başlamalı, boşluk içermemeli.',
  submission_links_not_taken: 'Bu aşamada bağlantı alınmıyor.',
  submission_too_many_files: 'Dosya sayısı bu aşamanın sınırını aşıyor.',
  submission_duplicate_file: 'Aynı dosya iki kez eklenmiş; birini kaldır.',
  submission_files_not_taken: 'Bu aşamada dosya alınmıyor.',
  submission_file_type_not_taken: 'Dosyalardan birinin türü bu aşamada alınmıyor.',
  submission_file_too_big: 'Dosyalardan biri bu aşamanın boyut sınırını aşıyor.',
  submission_status_invalid: 'Karar geçersiz; sayfayı yenileyip tekrar dene.',
  advance_rule_invalid: 'Geçiş kuralı geçersiz; sayfayı yenileyip yeniden seç.',
  advance_n_invalid: 'Kaç kişinin geçeceğini 1 ile 10000 arasında yaz.',
  advance_threshold_invalid: 'Eşik puanı yaz.',
  advance_entrants_required: 'Geçecekleri seç.',
  entrant_not_in_stage: 'Bu yarışmacı bu aşamada değil; sayfayı yenile.',
  stage_takes_no_items: 'Puanlama yöntemi bu arada değişti; sayfayı yenile.',
  item_key_invalid:
    'Kod harf ya da rakamla başlar; yalnız A–Z, rakam, - ve _ içerir, en çok 32 karakterdir.',
  item_key_taken: 'Bu kod kullanılıyor; başka bir kod yaz.',
  item_name_invalid: 'Ad en çok 200 karakter olabilir.',
  item_config_invalid: 'Puan geçersiz; sıfırdan büyük, en çok üç ondalıklı bir sayı yaz.',
  item_position_invalid: 'Liste bu arada değişti; sayfayı yenile.',
  too_many_items: 'Bir yarışmada kaldırılanlarla birlikte en çok 100 soru ya da görev olabilir.',
  unknown_item: 'Seçtiğin kaldırılmış; listeden yeniden seç.',
  verdict_invalid: 'Gönderimin sonucunu seç.',
  verdict_subtasks_invalid:
    'Alt görev puanlarını denetle: her biri en çok o alt görevin puanı kadar olur. Hepsi tamsa Tam puan seç.',
  verdict_outside_stage: 'Gönderim zamanı yarışmanın başlangıcı ile bitişi arasında olmalı.',
  verdict_in_future: 'Gönderim zamanı gelecekte; tarihi ve saati denetle.',
  verdict_time_required: 'Gönderimin yapıldığı zamanı yaz.',
  candidate_query_too_long: 'Arama en çok 100 karakter olabilir.',
  staff_query_too_short: 'Aramak için en az 3 karakter yaz.',
  staff_query_too_long: 'Arama en çok 64 karakter olabilir.',
  staff_not_member: 'Yalnız SKY LAB hesabı açık olanlar görevli olabilir.',
  judge_no_account: 'Bu kişi henüz giriş yapmamış; bir kez giriş yapınca jüri olabilir.',
  judge_stages_invalid: 'Aşamalar bu arada değişti; sayfayı yenile.',
  staff_no_account: 'Bu kişi henüz giriş yapmamış; bir kez giriş yapınca görevli olabilir.',
  owner_team_required: 'Sahip ekibi seç.',
  aggregation_invalid: 'Toplama kuralı geçersiz; sayfayı yenileyip yeniden seç.',
  series_needs_rank_points:
    'Puanı eksiye inebilen yarışma, puanları toplayan seride olmaz; serinin toplama kuralı olarak "Sıraya göre puan" seç.',
  tie_rule_invalid: 'Eşitlik kuralı geçersiz; sayfayı yenileyip yeniden seç.',
  best_n_invalid: 'Kaç sonucun sayılacağını 1 ile 100 arasında yaz.',
  rank_points_invalid: 'En az bir, en çok 100 sıra puanı yaz; hiçbiri eksi olamaz.',
  too_many_score_presets: 'En çok 20 hazır puan olabilir.',
  too_many_periods: 'Bir seride en çok 100 dönem olabilir.',
  award_title_required: 'Ödülün adını yaz.',
  award_title_too_long: 'Ödülün adı en çok 200 karakter olabilir.',
  award_kind_invalid: 'Ödülün türü geçersiz; sayfayı yenileyip tekrar dene.',
  award_ranks_invalid:
    'Dereceleri 1 ile 10000 arasında yaz; son derece ilk dereceden küçük olamaz.',
  award_position_invalid: 'Ödüllerin sırası bu arada değişti; sayfayı yenile.',
  award_not_manual: 'Bu ödül dereceye göre verilir; elle verilmez.',
  too_many_awards: 'Bir yarışmada arşivdekilerle en çok 100 ödül olabilir.',
  period_dates_invalid: 'İlk ve son günü yaz; son gün ilk günden önce olamaz.',
  period_overlap: 'Günleri başka bir dönemle çakışıyor.',
  period_slug_taken: 'Bu ad başka bir dönemin adıyla aynı adresi verir; adı değiştir.',
  slug_invalid: 'Bu addan adres üretilemiyor; adı değiştir.',
  entrant_person_unknown:
    'Bu katılımcı serinin öteki yarışmalarındaki kayıtlarla eşlenemiyor; adını yarışmanın kendi sayfasından gizle.',
};

/** `retryAfterSeconds` as when to try again. */
function tryAgain(fields: Record<string, unknown>): string {
  const seconds = Number(fields.retryAfterSeconds);
  return seconds > 0 ? `${formatWait(seconds)} sonra dene.` : 'biraz sonra dene.';
}

/** Why core refused an Owner team (event_owner_team_invalid, owner_team_invalid: reason). */
const OWNER_TEAM_REASONS: Record<string, string> = {
  privileged_team: 'Yönetim grupları (BASKAN gibi) sahip ekip olamaz; listeden bir ekip seç.',
  unknown_team: 'Bu ad bir ekip değil (lider grubu ya da bilinmeyen kod); listeden bir ekip seç.',
  invalid_code: 'Sahip ekip bir ekip kodu olmalı (ör. WEBLAB); listeden seç.',
};

/**
 * A Turkish sentence for a failed core call, for every place the panel shows
 * one: a known code (media refusals, door, short links) in its own words;
 * otherwise the status in Turkish (`statusText` lets a caller word one for its
 * own action). core's title and detail are not shown (only
 * that of a mail sent again too often is, in Turkish): a refusal
 * without a Turkish sentence of its own gets the status's or the caller's
 * general text. A network failure says the server could not be reached;
 * anything else is the caller's `fallback`.
 */
export function coreProblemMessage(
  error: unknown,
  fallback = 'Yüklenemedi',
  statusText: Partial<Record<number, string>> = {},
): string {
  if (!(error instanceof ProblemError)) {
    return isNetworkFailure(error)
      ? 'Sunucuya ulaşılamadı. Bağlantını denetleyip tekrar dene.'
      : fallback;
  }
  const fields = error.fields;
  switch (error.code) {
    case 'password_policy':
      return passwordPolicyMessage(fields.policy);
    case 'purpose_unknown':
      return `Sunucu bu yükleme amacını tanımıyor (${text(fields.purpose)}). Sayfayı yenileyip tekrar dene; sürerse yöneticiye haber ver.`;
    case 'purpose_forbidden':
      return `${purposeOf(error)} yüklemeye yetkin yok.`;
    case 'private_media_disabled':
      return `${purposeOf(error)} gizli bir dosya türü ve gizli dosya depolama henüz açılmadı; şimdilik yüklenemez.`;
    case 'purpose_requires_direct_upload':
      return `${purposeOf(error)} büyük dosya yüklemesiyle gönderilir; buradan yüklenemez.`;
    case 'media_too_large': {
      const maxBytes = Number(fields.maxBytes);
      return maxBytes > 0
        ? `Dosya çok büyük: ${purposeOf(error)} için en fazla ${formatBytes(maxBytes)} yüklenebilir.`
        : `Dosya ${purposeOf(error)} için çok büyük.`;
    }
    case 'media_image_too_large': {
      const maxPixels = Number(fields.maxPixels);
      const limit = maxPixels > 0 ? ` (en çok ${formatPixels(maxPixels)})` : '';
      return `Görselin çözünürlüğü çok yüksek${limit}. Daha küçük boyutta kaydedip yeniden yükle.`;
    }
    case 'media_type_not_allowed': {
      const allowed = typeNames(fields.allowedTypes);
      const sentence = `Bu dosya türü ${purposeOf(error)} için kabul edilmiyor.`;
      return allowed ? `${sentence} Kabul edilenler: ${allowed}.` : sentence;
    }
    case 'media_rate_limited': {
      const limit =
        fields.limit === 'volume'
          ? `günde en fazla ${formatBytes(Number(fields.maxDailyBytes))}`
          : `${within(Number(fields.uploadWindowSeconds))} en fazla ${Number(fields.maxUploads)} dosya`;
      const seconds = uploadRetryAfterSeconds(error);
      const wait =
        seconds === undefined
          ? 'Biraz sonra tekrar dene.'
          : `${formatWait(seconds)} sonra tekrar dene.`;
      return `Yükleme sınırına ulaştın: ${limit}. ${wait}`;
    }
    case 'media_purpose_mismatch': {
      const role = mediaRoleName(text(fields.role));
      const where = role ? `${role} olarak` : 'burada';
      return `Bu dosya ${purposeOf(error)} için yüklenmiş; ${where} kullanılamaz. Dosyayı bu alan için yeniden yükle.`;
    }
    case 'media_not_linkable':
      return 'Seçilen dosya artık kullanılamıyor: silinmiş, arşivlenmiş ya da kaydedilmeden süresi dolmuş. Dosyayı yeniden yükle.';
    case 'media_not_square':
      return 'Logo kare olmalı.';
    case 'team_profile_invalid':
    case 'group_attribute_too_long':
      return groupTextMessage(error);
    case 'role_placement':
      return rolePlacementMessage(fields.reason);
    case 'event_incomplete': {
      const missing = Array.isArray(fields.missing)
        ? fields.missing
            .map((field) => EVENT_FIELD_NAMES[text(field)] ?? text(field))
            .filter(Boolean)
        : [];
      return missing.length
        ? `Yayınlamak için eksik: ${missing.join(', ')}.`
        : 'Yayınlamak için ad, konum ve başlangıç tarihi gerekli.';
    }
    case 'import_ambiguous_email_column': {
      const columns = Array.isArray(fields.columns) ? fields.columns.map(text).filter(Boolean) : [];
      return columns.length
        ? `Birden fazla e-posta sütunu var: ${columns.join(', ')}. Birini silip yeniden yükle.`
        : CODE_MESSAGES.import_ambiguous_email_column;
    }
    case 'form_in_use': {
      const name = formInUseOf(error)?.event?.name;
      return name ? `Bu form şu etkinlikte kullanılıyor: ${name}.` : CODE_MESSAGES.form_in_use;
    }
    case 'invalid_id':
      return `Bağlantı geçersiz${paramName(fields.param)}; listeden yeniden aç.`;
    case 'invalid_query':
      return `Seçim geçersiz${paramName(fields.param)}; sayfayı yenileyip tekrar dene.`;
    case 'invalid_body':
      return 'Gönderilen bilgiler okunamadı; alanları denetle, sürerse sayfayı yenile.';
    case 'body_too_large': {
      const max = Number(fields.max);
      // The HTTP server's own ceiling (a file and its form), which an older core answers bare
      if (max >= SINGLE_STEP_MAX_BYTES) return SINGLE_STEP_TOO_LARGE;
      const limit = max > 0 ? ` (en çok ${formatBytes(max)})` : '';
      return `Gönderilen bilgiler çok uzun${limit}; kısaltıp tekrar dene.`;
    }
    case 'cancel_reason_too_long':
      return `İptal açıklaması en çok ${Number(fields.max) || 500} karakter olabilir.`;
    case 'field_required': {
      const label = EVENT_FIELD_LABELS[text(fields.field)];
      return label ? `${label} gerekli.` : 'Zorunlu bir alan boş; alanları denetle.';
    }
    case 'workspace_invalid': {
      if (!fields.field) return 'Değişen bir şey yok.';
      const label = WORKSPACE_FIELD_LABELS[text(fields.field)];
      return label
        ? `${label} geçersiz; düzeltip tekrar dene.`
        : 'Gönderilen bilgiler geçersiz; alanları denetle.';
    }
    case 'field_not_nullable': {
      const label = EVENT_FIELD_LABELS[text(fields.field)];
      return `${label ? `"${label}" ayarı` : 'Bir ayar'} boş gönderildi; ${RELOAD_AND_SAVE}`;
    }
    case 'certificate_rule_invalid':
      return (
        CERTIFICATE_RULE_REASONS[text(fields.reason)] ??
        'Sertifika kuralı geçersiz; kuralı denetle.'
      );
    case 'certificate_flags_invalid':
      return (
        CERTIFICATE_FLAGS_REASONS[text(fields.reason)] ??
        'Oturumların Sayılır ve Zorunlu işaretlerini denetle.'
      );
    case 'session_list_invalid':
      return (
        SESSION_LIST_REASONS[text(fields.reason)] ?? `Oturum listesi geçersiz; ${RELOAD_AND_SAVE}`
      );
    case 'short_url_invalid':
      return SHORT_URL_REASONS[text(fields.reason)] ?? statusText[400] ?? STATUS_MESSAGES[400];
    case 'competition_invalid':
      return (
        COMPETITION_REASONS[text(fields.reason)] ??
        'Yarışma bilgileri geçersiz; alanları denetleyip tekrar dene.'
      );
    case 'staff_search_rate_limited':
      return `Çok fazla arama yapıldı; ${tryAgain(fields)}`;
    case 'walk_in_rate_limited':
    case 'guest_apply_rate_limited':
      return `Çok fazla kayıt; ${tryAgain(fields)}`;
    case 'problem_report_rate_limited':
    case 'problem_report_image_status_rate_limited':
      return `Çok fazla istek gönderildi; ${tryAgain(fields)}`;
    case 'ticket_preview_rate_limited':
      return `Çok fazla örnek bilet açıldı; ${tryAgain(fields)}`;
    case 'ticket_pdf_unavailable':
      return `Bilet şu an çizilemiyor; ${tryAgain(fields)}`;
    case 'ticket_resend_rate_limited':
    case 'certificate_resend_rate_limited': {
      // One code for both limits: only core's detail says which was met
      const what = error.code === 'ticket_resend_rate_limited' ? 'Bu bilet' : 'Bu sertifika';
      const met = error.detail || `${what} çok sık gönderildi (saatte 3, günde 6).`;
      const seconds = Number(fields.retryAfterSeconds);
      return `${met} ${seconds > 0 ? `${formatWait(seconds)} sonra` : 'Daha sonra'} tekrar dene.`;
    }
    case 'skypass_wallet_rate_limited':
      return `Bu SkyPass ile çok fazla yanlış kod okundu; ${tryAgain(fields)}`;
    case 'event_closed':
      return eventClosedMessage(error) ?? 'Etkinlik girişe kapalı.';
    case 'event_owner_team_invalid':
    case 'owner_team_invalid':
      return OWNER_TEAM_REASONS[text(fields.reason)] ?? OWNER_TEAM_REASONS.unknown_team;
    case 'media_team_mismatch':
      return 'Bu fotoğraf başka bir ekibin etkinliğinde kullanılıyor. Yalnız kendi ekibinin fotoğraflarını kullanabilirsin.';
    default:
      if (error.code && CODE_MESSAGES[error.code]) return CODE_MESSAGES[error.code];
      if (error.status === 413) {
        // Only a bare 413 is the HTTP server's single-step ceiling; a coded
        // one is some other limit this table does not know yet.
        return error.code ? 'Dosya çok büyük.' : SINGLE_STEP_TOO_LARGE;
      }
      if (TITLE_MESSAGES[error.title]) return TITLE_MESSAGES[error.title];
      return (
        statusText[error.status] ??
        STATUS_MESSAGES[error.status] ??
        (error.status >= 500 ? SERVER_FAILED : fallback)
      );
  }
}
