import { groupTitle } from '@/lib/group-page';

/** Applications by their Keycloak client id, in the reader's words. */
const APPS: Record<string, string> = {
  core: 'Yönetim',
  admin: 'Yönetim paneli',
  forms: 'Forms',
  skyforms: 'Forms',
  skynotify: 'Notify',
  skymail: 'Notify',
  place: 'YıldızPlace',
  skycms: 'Site içerik yönetimi',
  'frontend-main': 'Site',
  'frontend-arge': 'AR-GE sitesi',
  'frontend-artlab': 'ARTLAB sitesi',
  'frontend-yildizjam': 'Yıldız Jam sitesi',
  'frontend-skydays': 'SkyDays sitesi',
  'realm-management': 'Hesap sistemi',
  'account-center': 'Hesap merkezi',
};

/** Roles by their key (core-backend internal/authz), the same on every client unless the pair is listed. */
const ROLES: Record<string, string> = {
  'event:manage': 'Etkinlik yönetimi',
  'season:manage': 'Sezon yönetimi',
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
  'global:read': 'Her şeyi okuma',
  'audit:read': 'Denetim kaydı',
  'url:create': 'Kısa link açma',
  'url:get': 'Kısa linkleri görme',
  'url:update': 'Kısa link düzenleme',
  'url:delete': 'Kısa link silme',
  'url:access': 'Kısa link',
  'url:moderator': 'Kısa link denetimi',
  'skyforms:access': 'Forms erişimi',
  'skyforms:form:manage': 'Form yönetimi',
  'skyforms:response:manage': 'Yanıt yönetimi',
  'skyforms:feedback:manage': 'Geri bildirim formları',
  'skyforms:read-all': 'Bütün formları okuma',
  'skyforms:*': 'Tam yetki',
  'skynotify:access': 'Notify erişimi',
  'skynotify:templates:read': 'Şablonları okuma',
  'skynotify:templates:write': 'Şablon düzenleme',
  'skynotify:lists:read': 'Listeleri okuma',
  'skynotify:lists:write': 'Liste düzenleme',
  'skynotify:mails:read': 'E-postaları okuma',
  'skynotify:mails:write': 'E-posta yazma',
  'skynotify:mails:send': 'Gönderme',
  'skynotify:mails:approve': 'Onaylama',
  'skynotify:announcements:send': 'Duyuru gönderme',
  'place:admin': 'Yönetici',
  'place:moderator': 'Moderatör',
  'content:read': 'İçerik okuma',
  'content:write': 'İçerik yazma',
  'cms:access': 'İçerik yönetimi',
  'client:admin': 'Uygulama yönetimi',
};

/** An application's name; an unknown client keeps its id. */
export function appName(clientId: string): string {
  return APPS[clientId] ?? clientId;
}

/** A role's name; an unknown role keeps its key, so nothing is hidden. */
export function roleName(role: string): string {
  return ROLES[role] ?? role;
}

/** "Notify: Onaylama": a role with the application it belongs to ("Forms erişimi" names it already). */
export function appRoleName(clientId: string, role: string): string {
  const app = appName(clientId);
  const name = roleName(role);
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
  if (parts.length === 1 && last === 'UYELER') return { title: 'Üyeler', detail: null };
  if (parts.length === 1 && last === 'ROLLER') return { title: 'Roller', detail: null };
  return { title: groupTitle(group), detail: null };
}
