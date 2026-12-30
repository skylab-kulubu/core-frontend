import type { SideNavSection } from '@skylab-kulubu/skylcn-ui';
import {
  Crown,
  History,
  LayoutDashboard,
  LayoutGrid,
  Settings2,
  Users,
  type LucideIcon,
} from 'lucide-react';
import type { Person, TeamAuditRecord, TeamLeader } from '@/lib/api/identity';
import type { ManagementTerm } from '@/lib/api/management-memberships';
import { isLeaderGroupPath, isPrivileged, isTeamGroupPath } from '@/lib/auth/groups';
import { ROLES_ROOT } from '@/lib/role-placement';

/** A Group page's own pages, as its menu names them (Entra's group: Overview, Members, Owners…). */
export type GroupSection = 'overview' | 'members' | 'leaders' | 'roles' | 'settings' | 'audit';

export const GROUP_SECTION_LABELS: Record<GroupSection, string> = {
  overview: 'Genel bakış',
  members: 'Üyeler',
  leaders: 'Liderler ve alt ekipler',
  roles: 'Uygulama rolleri',
  settings: 'Ayarlar',
  audit: 'Denetim kaydı',
};

/** The icon before each page's name in the menu; the one the panel draws for it elsewhere. */
export const GROUP_SECTION_ICONS: Record<GroupSection, LucideIcon> = {
  overview: LayoutDashboard,
  members: Users,
  leaders: Crown,
  roles: LayoutGrid,
  settings: Settings2,
  audit: History,
};

const SEGMENTS: Record<Exclude<GroupSection, 'overview'>, string> = {
  members: 'members',
  leaders: 'leaders',
  roles: 'roles',
  settings: 'settings',
  audit: 'audit',
};

/** The address of one of a Group's pages, under Gruplar or Ekiplerim. */
export function groupSectionHref(base: string, id: string, section: GroupSection): string {
  const root = `${base}/${encodeURIComponent(id)}`;
  return section === 'overview' ? root : `${root}/${SEGMENTS[section]}`;
}

/** The page an address opens: the segment after the Group's id; the overview without one. */
export function groupSectionOf(pathname: string | null | undefined): GroupSection {
  const parts = (pathname ?? '').split('/').filter(Boolean);
  const segment = parts[2];
  const found = (Object.entries(SEGMENTS) as [GroupSection, string][]).find(
    ([, value]) => value === segment,
  );
  return found ? found[0] : 'overview';
}

/** What a Group is, read from its path the way core reads it. */
export type GroupKind = 'management' | 'team' | 'subteam' | 'leaders' | 'roles' | 'area';

export const GROUP_KIND_LABELS: Record<GroupKind, string> = {
  management: 'Yönetim',
  team: 'Ekip',
  subteam: 'Alt ekip',
  leaders: 'Lider grubu',
  roles: 'Rol grubu',
  area: 'Grup',
};

export function groupKind(path: string): GroupKind {
  if (isLeaderGroupPath(path)) return 'leaders';
  if (isPrivileged([path])) return 'management';
  if (path === ROLES_ROOT || path.startsWith(`${ROLES_ROOT}/`)) return 'roles';
  if (isTeamGroupPath(path)) return path.split('/').filter(Boolean).length > 3 ? 'subteam' : 'team';
  return 'area';
}

/** The club's root Group: everyone with an account is in it, a member of the year or not. */
export const isEveryone = (path: string) => path === '/UYELER';
export const EVERYONE_LABEL = 'Kayıtlı kişiler';

export const groupSectionLabel = (section: GroupSection, everyone = false): string =>
  section === 'members' && everyone ? 'Kişiler' : GROUP_SECTION_LABELS[section];

/** The name a Group is shown by: its Turkish display name, else its code; the root's own words. */
export function groupTitle(group: {
  name: string;
  path?: string;
  attributes?: Record<string, string>;
}): string {
  if (group.path && isEveryone(group.path)) return EVERYONE_LABEL;
  return (
    group.attributes?.display_name_tr?.trim() || group.attributes?.displayName?.trim() || group.name
  );
}

/** The name a sentence says: the code a Team is known by; the root Group by its own words. */
export const groupCalled = (group: { name: string; path: string }): string =>
  isEveryone(group.path) ? EVERYONE_LABEL : group.name;

/** What the reader may open beside the overview, and the counts written beside each page. */
export type GroupPages = {
  leaders: boolean;
  roles: boolean;
  audit: boolean;
  /** The Group holds everyone with an account (isEveryone). */
  everyone?: boolean;
  counts: Partial<Record<GroupSection, number>>;
};

/** A page of a Team's workspace beside the Group's own pages (Toplantılar, …). */
export type WorkspacePage = { href: string; label: string; icon: LucideIcon; badge?: number };

/**
 * The Group's menu: its overview, then the Team workspace's pages when it has one, then its
 * people, then how it is set up.
 */
export function groupMenuSections(
  base: string,
  id: string,
  pages: GroupPages,
  work: readonly WorkspacePage[] = [],
): SideNavSection[] {
  const item = (section: GroupSection) => ({
    href: groupSectionHref(base, id, section),
    label: groupSectionLabel(section, pages.everyone),
    icon: GROUP_SECTION_ICONS[section],
    badge: pages.counts[section],
  });
  return [
    { items: [item('overview')] },
    ...(work.length ? [{ items: [...work] }] : []),
    { label: 'Kişiler', items: [item('members'), ...(pages.leaders ? [item('leaders')] : [])] },
    {
      label: 'Yönetim',
      items: [
        ...(pages.roles ? [item('roles')] : []),
        item('settings'),
        ...(pages.audit ? [item('audit')] : []),
      ],
    },
  ];
}

/** A member's place in the Group: a Leader, a Coordinator or a member. */
export type MemberRole = 'leader' | 'coordinator' | 'member';

/** A member without a duty is a "Üye" of the Team alone: "Üye" by itself is a paid year. */
export const memberRoleLabel = (role: MemberRole, isTeam: boolean): string =>
  ({
    leader: 'Lider',
    coordinator: 'Koordinatör',
    member: isTeam ? 'Ekip üyesi' : 'Grup üyesi',
  })[role];

/**
 * A member's role: what core's Leader list says (LIDERLER before KOORDINATORLER),
 * else the Leader group they sit in, else a member.
 */
export function memberRole(
  member: Pick<Person, 'id' | 'sourceGroupPath'>,
  leaders: readonly Pick<TeamLeader, 'id' | 'kind'>[],
): MemberRole {
  const kinds = leaders.filter((leader) => leader.id === member.id).map((leader) => leader.kind);
  if (kinds.includes('LIDERLER')) return 'leader';
  if (kinds.includes('KOORDINATORLER')) return 'coordinator';
  const source = member.sourceGroupPath ?? '';
  if (source.endsWith('/LIDERLER')) return 'leader';
  if (source.endsWith('/KOORDINATORLER')) return 'coordinator';
  return 'member';
}

/** Leaders first, then Coordinators, then members; each by name. */
export function sortMembers<T extends Pick<Person, 'firstName' | 'lastName' | 'email'>>(
  rows: readonly T[],
  roleOf: (row: T) => MemberRole,
): T[] {
  const rank: Record<MemberRole, number> = { leader: 0, coordinator: 1, member: 2 };
  return [...rows].sort(
    (a, b) =>
      rank[roleOf(a)] - rank[roleOf(b)] ||
      personName(a).localeCompare(personName(b), 'tr', { sensitivity: 'base' }),
  );
}

export function personName(person: Pick<Person, 'firstName' | 'lastName' | 'email'>): string {
  return `${person.firstName ?? ''} ${person.lastName ?? ''}`.trim() || person.email || 'Adsız';
}

/**
 * When each person was added, from the audit record: the newest successful
 * `member.add` or `leader.add` naming them (rows come newest first). People
 * added before the record began have none.
 */
export function addedDates(records: readonly TeamAuditRecord[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const row of records) {
    if (row.outcome !== 'ok') continue;
    if (row.action !== 'member.add' && row.action !== 'leader.add') continue;
    const id = row.target?.id;
    if (id && !out.has(id)) out.set(id, row.occurredAt);
  }
  return out;
}

/**
 * The open management terms of this Group's people (core's management
 * memberships): the terms of the Group itself and of the Groups under it the
 * members sit in, by person.
 */
export function termsByPerson(
  terms: readonly ManagementTerm[],
  groupId: string,
  members: readonly Pick<Person, 'id' | 'sourceGroupId'>[],
): Map<string, ManagementTerm> {
  const groups = new Set([groupId, ...members.map((m) => m.sourceGroupId).filter(Boolean)]);
  const out = new Map<string, ManagementTerm>();
  for (const term of terms) {
    if (!groups.has(term.groupId)) continue;
    const held = out.get(term.userId);
    // The term that ends first is the one to act on
    if (!held || (term.endsAt ?? '9999') < (held.endsAt ?? '9999')) out.set(term.userId, term);
  }
  return out;
}

/** The audit actions in the panel's words. */
const AUDIT_ACTIONS: Record<string, string> = {
  'member.add': 'Üye eklendi',
  'member.remove': 'Üye çıkarıldı',
  'leader.add': 'Lider atandı',
  'leader.remove': 'Liderlikten çıkarıldı',
  'team.create': 'Grup açıldı',
  'team.delete': 'Grup silindi',
  'team.code': 'Kod değişti',
  'team.profile': 'Ekip bilgileri değişti',
  'team.move': 'Taşındı',
  'group.attributes': 'Ayarlar değişti',
  'group.roles': 'Roller değişti',
  'app.assign': 'Uygulama rolü verildi',
  'app.unassign': 'Uygulama rolü alındı',
  'membership.term.extend': 'Görev uzatıldı',
  'membership.term.handover': 'Görev devredildi',
  'membership.term.expired': 'Görev süresi doldu',
  'club_membership.year': 'Üyelik yılı ayarlandı',
  'co_organizer.add': 'Ortak düzenleyen eklendi',
  'co_organizer.remove': 'Ortak düzenleyen çıkarıldı',
  'co_organizer.change': 'Ortak düzenleyen ayarı değişti',
  'ticket.resend': 'Bilet yeniden gönderildi',
  'ticket.link.renew': 'Bilet bağlantısı yenilendi',
  'ticket.cancel': 'Bilet iptal edildi',
  'ticket.restore': 'Bilet iptali geri alındı',
  'ticket.promote': 'Bilet öne alındı',
  'ticket.import': 'Katılımcılar eklendi',
  'ticket.import.preview': 'İçe aktarma önizlendi',
  'ticket.walk_in': 'Kapıda kayıt yapıldı',
  'ticket.export': 'Rapor indirildi',
  'workspace.export': 'Ekip raporu indirildi',
  'raffle.draw': 'Çekiliş yapıldı',
  'raffle.forfeit': 'Çekilişte yedek çağrıldı',
  'user.enable': 'Hesap açıldı',
  'user.disable': 'Hesap kapatıldı',
  'user.password.set': 'Geçici parola verildi',
  'user.password.mail': 'Parola sıfırlama e-postası gönderildi',
  'user.email.change': 'E-posta değişti',
  'user.email.verify': 'E-posta doğrulandı',
  'user.email.mail': 'Doğrulama e-postası gönderildi',
  'user.email.primary': 'Birincil adres değişti',
  'user.required_actions': 'Girişte istenenler değişti',
  'user.credential.remove': 'Giriş yöntemi kaldırıldı',
  'user.idp.unlink': 'Hesap bağlantısı kaldırıldı',
  'user.lockout.clear': 'Hesap kilidi açıldı',
  'user.profile': 'Profil değişti',
  'user.roles': 'Kişinin rolleri değişti',
  // The request to erase the account; the erasure itself comes later
  'user.delete': 'Hesap silme istendi',
  'user.logout': 'Oturumları kapatıldı',
  'keycloak.client': 'Uygulama ayarı değişti',
  'keycloak.role': 'Rol tanımı değişti',
};

export function auditActionLabel(action: string): string {
  return AUDIT_ACTIONS[action] ?? 'Başka bir değişiklik';
}

/** Who made a change when core knows no name for them, from what allowed it (the row's basis). */
const AUDIT_BASES: Record<string, string> = {
  privileged: 'Yönetici',
  leader: 'Lider',
  none: 'Yetkisiz kişi',
  system: 'Sistem',
  event_editor: 'Etkinliği düzenleyen',
  door_staff: 'Kapı görevlisi',
  // A service account, or a person core has never seen: the row does not say which
  console: 'Adsız hesap',
};

/** What signed in to Keycloak for a console row: its own administrators' realm, or an automation. */
const KEYCLOAK_ADMINS = 'keycloak:master';
const KEYCLOAK_AUTOMATION = 'keycloak:reconcile';

export function auditActorLabel(actor: TeamAuditRecord['actor']): string {
  if (actor?.displayName) return actor.displayName;
  if (actor?.client === KEYCLOAK_AUTOMATION) return 'Sistem';
  if (actor?.client === KEYCLOAK_ADMINS) return 'Yönetici hesabı';
  return AUDIT_BASES[actor?.basis ?? ''] ?? 'Bilinmeyen kişi';
}

/** Where a change came from when not directly from the panel. */
const AUDIT_VIAS: Record<string, string> = {
  invitation: 'Davet',
  access_request: 'Erişim talebi',
  access_review: 'Erişim gözden geçirme',
  console: 'Keycloak konsolu',
};

/** The source of a change; null for one made directly in the panel. */
export function auditViaLabel(via: string | null | undefined): string | null {
  return via ? (AUDIT_VIAS[via] ?? 'Başka yol') : null;
}

/** Who made a change and, when not directly in the panel, from where: "Ada L · Davet". */
export function auditByline(row: Pick<TeamAuditRecord, 'actor' | 'via'>): string {
  // Nobody sat at the console for an automation's change
  const via = row.actor?.client === KEYCLOAK_AUTOMATION ? null : auditViaLabel(row.via);
  return [auditActorLabel(row.actor), via].filter(Boolean).join(' · ');
}

/** Who took a duty over; null for a row that is not a handover. */
export function auditSuccessor(row: Pick<TeamAuditRecord, 'successor'>): string | null {
  return row.successor?.displayName ? `Devralan: ${row.successor.displayName}` : null;
}

const AUDIT_OUTCOMES: Record<TeamAuditRecord['outcome'], string> = {
  ok: 'Tamam',
  // core could not learn whether Keycloak made the change; it does not come back to the row
  pending: 'Sonucu bilinmiyor',
  failed: 'Olmadı',
  denied: 'Reddedildi',
};

export function auditOutcomeLabel(outcome: TeamAuditRecord['outcome']): string {
  return AUDIT_OUTCOMES[outcome] ?? 'Bilinmiyor';
}

/** A Group as a row of the Groups tree: how deep it sits and whether Groups sit under it. */
export type GroupTreeRow<T extends { path: string }> = {
  group: T;
  depth: number;
  hasChildren: boolean;
};

/**
 * The Groups as a tree, each followed by the ones under it (path order), leaving
 * out the ones under a folded Group. A Group whose parent is not in the list
 * starts at the top.
 */
export function groupTreeRows<T extends { path: string }>(
  groups: readonly T[],
  folded: ReadonlySet<string> = new Set(),
): GroupTreeRow<T>[] {
  const sorted = [...groups].sort((a, b) => a.path.localeCompare(b.path, 'en'));
  const paths = new Set(sorted.map((g) => g.path));
  const depthOf = new Map<string, number>();
  const out: GroupTreeRow<T>[] = [];
  for (const group of sorted) {
    const parent = group.path.slice(0, group.path.lastIndexOf('/'));
    const depth = parent && paths.has(parent) ? (depthOf.get(parent) ?? 0) + 1 : 0;
    depthOf.set(group.path, depth);
    const hidden = [...folded].some((path) => group.path.startsWith(`${path}/`));
    if (hidden) continue;
    out.push({
      group,
      depth,
      hasChildren: sorted.some((other) => other.path.startsWith(`${group.path}/`)),
    });
  }
  return out;
}
