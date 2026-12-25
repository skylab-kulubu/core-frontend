import { groupTitle } from '@/lib/group-page';

/** Applications by their Keycloak client id, in the reader's words. */
const APPS: Record<string, string> = {
  core: 'Yönetim',
  admin: 'Yönetim paneli',
  forms: 'Forms',
  skyforms: 'Forms',
  skynotify: 'Notify',
  // The new SkyMail (shared mailboxes). Until 2026-11-26 this was SkyNotify's client id; that client is gone.
  skymail: 'SkyMail',
  place: 'YıldızPlace',
  skycms: 'Site içerik yönetimi',
  'frontend-main': 'Site',
  'frontend-arge': 'AR-GE sitesi',
  'frontend-artlab': 'ARTLAB sitesi',
  'frontend-yildizjam': 'Yıldız Jam sitesi',
  'frontend-skydays': 'SkyDays sitesi',
  'realm-management': 'Hesap sistemi',
  'account-center': 'Hesap merkezi',
  skycloud: 'SkyCloud',
  'cloudflare-zero-trust': 'Cloudflare Access',
};

/** Roles by their key (core-backend internal/authz), the same on every client unless the pair is listed. */
const ROLES: Record<string, string> = {
  'event:manage': 'Etkinlik yönetimi',
  'season:manage': 'Yıl yönetimi',
  'ticket:manage': 'Bilet yönetimi',
  'ticket:validate': 'Kapıda bilet okuma',
  'competitor:manage': 'Yarışmacı yönetimi',
  'competition:manage': 'Yarışma yönetimi',
  'media:manage': 'Dosya yönetimi',
  'media:private:read': 'Gizli dosyaları okuma',
  'certificate:manage': 'Sertifika yönetimi',
  'certificate:issue': 'Sertifika verme',
  'certificate:revoke': 'Sertifika iptali',
  'certificate:template:manage': 'Sertifika şablonları',
  'certificate:binding:manage': 'Sertifika varsayılanları',
  'users:manage': 'Kullanıcı yönetimi',
  'users:read': 'Kullanıcıları okuma',
  'groups:manage': 'Grup yönetimi',
  'github:activity:read': 'GitHub etkinliği',
  'subject-request:manage': 'KVKK başvuruları',
  'workspace:manage': 'Çalışma alanı yönetimi',
  'news:manage': 'Haber yönetimi',
  'news:approve': 'Haber onayı',
  'global:read': 'Her şeyi okuma',
  'audit:read': 'Denetim kaydı',
  'url:create': 'Kısa link açma',
  'url:get': 'Kısa linkleri görme',
  'url:update': 'Kısa link düzenleme',
  'url:delete': 'Kısa link silme',
  'url:access': 'Kısa link',
  'url:moderator': 'Kısa link denetimi',
  'url:forms': 'Form kısa linkleri',
  'ticket:forms': 'Form yanıtından bilet',
  'media:attach': 'Dosya bağlama',
  'members:read': 'Kişileri okuma',
  'audience:read': 'Alıcıları okuma',
  'communication-preferences:read': 'İletişim tercihlerini okuma',
  'consent:record': 'İletişim izni kaydı',
  'consent:audience:read': 'İletişim izni verenleri okuma',
  'account-erasures:read': 'Hesap silme isteklerini okuma',
  'skyforms:access': 'Forms erişimi',
  'skyforms:form:manage': 'Form yönetimi',
  'skyforms:response:manage': 'Yanıt yönetimi',
  'skyforms:feedback:manage': 'Geri bildirim formları',
  'skyforms:read-all': 'Bütün formları okuma',
  'skyforms:*': 'Tam yetki',
  'skyforms:feedback:*': 'Bütün geri bildirim formları',
  'skynotify:access': 'Notify erişimi',
  'skynotify:templates:read': 'Şablonları okuma',
  'skynotify:templates:write': 'Şablon düzenleme',
  'skynotify:lists:read': 'Listeleri okuma',
  'skynotify:lists:write': 'Liste düzenleme',
  'skynotify:mails:read': 'E-postaları okuma',
  'skynotify:mails:write': 'Onaysız gönderme',
  'skynotify:mails:send': 'Gönderme',
  'skynotify:mails:approve': 'Onaylama',
  'skynotify:system-mails:read': 'Sistem e-postalarını okuma',
  'skynotify:announcements:send': 'Duyuru gönderme',
  'skynotify:audit:read': 'Maskeli içeriği açanları görme',
  'skynotify:suppressions:manage': 'Engellenen adres yönetimi',
  'skynotify:unsubscribes:reactivate': 'Abonelik çıkışını geri alma',
  'skymail:use': 'Kendi kulüp adresi',
  'skymail:manage': 'Ekip kutusu (info@)',
  'skymail:read': 'Her şeyi okuma',
  'skymail:addresses': 'Kulüp adresi yönetimi',
  'cloudflare:zero-trust:access': 'Kulüp araçlarına erişim',
  'skycloud:access': 'SkyCloud erişimi',
  'place:admin': 'Yönetici',
  'place:moderator': 'Moderatör',
  'content:read': 'İçerik okuma',
  'content:write': 'İçerik yazma',
  'cms:access': 'İçerik yönetimi',
  'client:admin': 'Uygulama yönetimi',
};

/** Roles whose name says nothing without the client: "<client> <role>". */
const PAIRS: Record<string, string> = {
  'skycloud admin': 'Yönetici',
};

/** An application's name; an unknown client keeps its id. */
export function appName(clientId: string): string {
  return APPS[clientId] ?? clientId;
}

/** A role's name, on its client when given; an unknown role keeps its key, so nothing is hidden. */
export function roleName(role: string, clientId?: string): string {
  return (clientId ? PAIRS[`${clientId} ${role}`] : undefined) ?? ROLES[role] ?? role;
}

/** Whether a search finds a role by its key, its name or its application's id or name. */
export function roleMatches(query: string, clientId: string, role: string): boolean {
  const q = query.trim().toLocaleLowerCase('tr');
  if (!q) return true;
  return [role, roleName(role, clientId), clientId, appName(clientId)].some((field) =>
    field.toLocaleLowerCase('tr').includes(q),
  );
}

/** "Notify: Onaylama": a role with the application it belongs to ("Forms erişimi" names it already). */
export function appRoleName(clientId: string, role: string): string {
  const app = appName(clientId);
  const name = roleName(role, clientId);
  return name.startsWith(app) ? name : `${app}: ${name}`;
}

const LEADER_KINDS: Record<string, string> = {
  LIDERLER: 'Lider',
  KOORDINATORLER: 'Koordinatör',
};

/**
 * A Group as a person reads it, not its path: "GECEKODU · Lider" for a Team's
 * Leader group, the Team's name for a Team, "Rol grubu" beside a group under
 * /ROLLER. The full path stays for a tooltip.
 */
export function groupPlainName(group: {
  name: string;
  path: string;
  attributes?: Record<string, string>;
}): { title: string; detail: string | null } {
  const parts = group.path.split('/').filter(Boolean);
  const last = parts.at(-1) ?? group.name;
  const leader = LEADER_KINDS[last];
  if (leader && parts.length >= 2) return { title: parts.at(-2)!, detail: leader };
  if (parts[0] === 'ROLLER' && parts.length > 1)
    return { title: groupTitle(group), detail: 'Rol grubu' };
  if (parts.length === 1 && last === 'UYELER') return { title: 'Kayıtlı kişiler', detail: null };
  if (parts.length === 1 && last === 'ROLLER') return { title: 'Roller', detail: null };
  return { title: groupTitle(group), detail: null };
}
