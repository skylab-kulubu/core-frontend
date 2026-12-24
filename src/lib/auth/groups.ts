export function extractGroupsFromClaims(payload: Record<string, unknown> | null): string[] {
  if (!payload) return [];
  const raw = payload.groups ?? payload.group;
  if (Array.isArray(raw)) {
    return raw.filter((g): g is string => typeof g === 'string' && g.length > 0);
  }
  if (typeof raw === 'string' && raw.trim()) {
    return raw.split(/[\s,]+/).filter(Boolean);
  }
  return [];
}

const LEADER_SUBGROUPS = ['LIDERLER', 'KOORDINATORLER'] as const;

/**
 * Privileged: a member of one of core's six roots (`/ADMIN`, `/YK`, `/DK` and
 * the same under `/UYELER`) or of a Group under one, anchored as core reads
 * them (ADR 0065): `/UYELER/ARGE/YK` is no Privileged root.
 */
export function isPrivileged(groups: readonly string[]): boolean {
  return groups.some((g) => /^\/(UYELER\/)?(ADMIN|YK|DK)(\/|$)/.test(g));
}

/** In ADMIN itself: the people who run the platform. */
export function isAdmin(groups: readonly string[]): boolean {
  return groups.some((g) => /^\/(UYELER\/)?ADMIN(\/|$)/.test(g));
}

/** In ADMIN or YK (not DK): the people who run every team. */
export function isAdminOrYk(groups: readonly string[]): boolean {
  return groups.some((g) => /^\/(UYELER\/)?(ADMIN|YK)(\/|$)/.test(g));
}

/**
 * A Team's own Group, as core's TeamOf reads it: at least
 * `/UYELER/<area>/<team>`, under no Privileged root, no Leader group on the way.
 */
export function isTeamGroupPath(path: string): boolean {
  const parts = path.split('/').slice(1);
  return (
    path.startsWith('/UYELER/') &&
    parts.length >= 3 &&
    parts.every((part) => part !== '' && !LEADER_SUBGROUPS.some((leader) => leader === part)) &&
    !isPrivileged([path])
  );
}

/** A Team's Leader group: `LIDERLER` or `KOORDINATORLER` as the path's last segment. */
export function isLeaderGroupPath(path: string | undefined): boolean {
  return !!path && /^\/[^/]+(\/[^/]+)*\/(LIDERLER|KOORDINATORLER)$/.test(path);
}

/**
 * Who sees the SkyApp handoff settings: the same rule as Keycloak's sky-handoff admin API
 * (its `admin-group`, `/ADMIN` by default, a subgroup of it included; 403 for anyone else).
 * `/UYELER/ADMIN` is a Privileged root for core, but not that group.
 */
export function canManageHandoffTargets(groups: readonly string[]): boolean {
  return groups.some((g) => /^\/ADMIN(\/|$)/.test(g));
}

/** In some Leader group: a Group whose last segment is LIDERLER or KOORDINATORLER (core's isAnyLeader). */
export function isLeader(groups: readonly string[]): boolean {
  return groups.some(isLeaderGroupPath);
}

/** The Owner teams the person leads by the group rule: the segment right above a Leader group (ownerLevels). */
export function leaderOwnerTeams(groups: readonly string[]): string[] {
  const teams = new Set<string>();
  for (const g of groups) {
    if (isPrivileged([g])) continue;
    const match = g.match(/\/([^/]+)\/(LIDERLER|KOORDINATORLER)$/);
    if (match) teams.add(match[1]);
  }
  return [...teams];
}

/**
 * A person's levels in the Owner team, by whole path segments as core's ownerLevels reads them:
 * a member is in a Group one of whose segments is the owner, a Leader in a Leader group that is
 * the last segment, right under the owner (`/…/AIRLAB/LIDERLER`, not `/…/AIRLAB/LIDERLER-ESKI`
 * or `/…/AIRLAB/LIDERLER/ESKI`). Paths under a Privileged root name no Owner team.
 */
export function ownerLevels(groups: readonly string[], owner: string): Array<'LEADER' | 'MEMBER'> {
  if (!owner) return [];
  let leader = false;
  let member = false;
  for (const g of groups) {
    if (isPrivileged([g])) continue;
    const segments = g.split('/').filter(Boolean);
    segments.forEach((segment, i) => {
      if (segment !== owner) return;
      member = true;
      const next = segments[i + 1];
      if (i === segments.length - 2 && LEADER_SUBGROUPS.some((sub) => sub === next)) leader = true;
    });
  }
  const out: Array<'LEADER' | 'MEMBER'> = [];
  if (leader) out.push('LEADER');
  if (member) out.push('MEMBER');
  return out;
}

export type EventWriteAction = 'create' | 'update' | 'delete';

/**
 * The group rule for writing an Event, standing in only when core's capabilities cannot be read:
 * ADMIN and YK, the Owner team's Leaders (and GECEKODU's members). DK reads, it writes nothing.
 */
export function canWriteEvent(
  groups: readonly string[],
  ownerTeam: string,
  action: EventWriteAction,
): boolean {
  if (isAdminOrYk(groups)) return true;
  const levels = ownerLevels(groups, ownerTeam);
  const needed: Array<'LEADER' | 'MEMBER'> =
    ownerTeam === 'GECEKODU' && action !== 'delete' ? ['LEADER', 'MEMBER'] : ['LEADER'];
  return levels.some((level) => needed.includes(level));
}

/** ADMIN and YK write Seasons; DK reads them. */
export function canWriteSeason(groups: readonly string[]): boolean {
  return isAdminOrYk(groups);
}

export function canCheckInForTeam(groups: readonly string[], ownerTeam: string): boolean {
  if (isAdminOrYk(groups)) return true;
  return ownerLevels(groups, ownerTeam).includes('LEADER');
}

export function canCheckInForEvent(
  groups: readonly string[],
  ownerTeam: string,
  userId: string | undefined,
  doorStaffIds: readonly string[] = [],
): boolean {
  return canCheckInForTeam(groups, ownerTeam) || (!!userId && doorStaffIds.includes(userId));
}

export function canManageCompetitors(groups: readonly string[], ownerTeam: string): boolean {
  if (isAdminOrYk(groups)) return true;
  return ownerLevels(groups, ownerTeam).includes('LEADER');
}

export function canSeeSchedulingNav(groups: readonly string[]): boolean {
  return isPrivileged(groups) || isLeader(groups);
}

export function extractResourceRoles(payload: Record<string, unknown> | null): string[] {
  if (!payload) return [];
  const ra = payload.resource_access;
  if (!ra || typeof ra !== 'object') return [];
  const clients = ra as Record<string, unknown>;
  const entry = clients.core;
  if (!entry || typeof entry !== 'object') return [];
  const raw = (entry as Record<string, unknown>).roles;
  if (!Array.isArray(raw)) return [];
  return [
    ...new Set(raw.filter((role): role is string => typeof role === 'string' && role.length > 0)),
  ];
}

export function canUseUrls(groups: readonly string[], roles: readonly string[]): boolean {
  if (isPrivileged(groups)) return true;
  return roles.some((role) => role.startsWith('url:'));
}

export function canModerateUrls(groups: readonly string[], roles: readonly string[]): boolean {
  if (isPrivileged(groups)) return true;
  return roles.includes('url:moderator');
}

/** The Sertifikalar menu: templates and defaults. Issuing and revoking happen in each event's tab. */
export function canUseCertificates(groups: readonly string[], roles: readonly string[]): boolean {
  if (isPrivileged(groups) || isLeader(groups)) return true;
  return (
    roles.includes('certificate:template:manage') || roles.includes('certificate:binding:manage')
  );
}

export function canIssueCertificates(
  groups: readonly string[],
  roles: readonly string[],
  ownerTeam: string,
): boolean {
  // DK reads certificates, it does not issue them
  if (isAdminOrYk(groups) || ownerLevels(groups, ownerTeam).includes('LEADER')) return true;
  return ownerLevels(groups, ownerTeam).length > 0 && roles.includes('certificate:issue');
}

export function canReadCertificates(
  groups: readonly string[],
  roles: readonly string[],
  ownerTeam: string,
): boolean {
  if (isPrivileged(groups) || ownerLevels(groups, ownerTeam).includes('LEADER')) return true;
  return (
    ownerLevels(groups, ownerTeam).length > 0 &&
    roles.some((role) => role === 'certificate:issue' || role === 'certificate:revoke')
  );
}

export function canUseCertificateWorkspace(
  groups: readonly string[],
  roles: readonly string[],
  ownerTeam: string,
): boolean {
  if (isPrivileged(groups) || ownerLevels(groups, ownerTeam).includes('LEADER')) return true;
  return (
    ownerLevels(groups, ownerTeam).length > 0 &&
    roles.some((role) => role.startsWith('certificate:'))
  );
}

function canUseCertificateRoleForTeam(
  groups: readonly string[],
  roles: readonly string[],
  ownerTeam: string,
  role: string,
): boolean {
  // A write (bind, revoke, edit a template): ADMIN and YK, not DK
  if (isAdminOrYk(groups) || ownerLevels(groups, ownerTeam).includes('LEADER')) return true;
  return ownerLevels(groups, ownerTeam).length > 0 && roles.includes(role);
}

export function canBindCertificateTemplates(
  groups: readonly string[],
  roles: readonly string[],
  ownerTeam: string,
): boolean {
  return canUseCertificateRoleForTeam(groups, roles, ownerTeam, 'certificate:binding:manage');
}

export function canRevokeCertificates(
  groups: readonly string[],
  roles: readonly string[],
  ownerTeam: string,
): boolean {
  return canUseCertificateRoleForTeam(groups, roles, ownerTeam, 'certificate:revoke');
}

export function canManageCertificateTemplates(
  groups: readonly string[],
  roles: readonly string[],
): boolean {
  // A write (a new template): ADMIN and YK, not DK
  return isAdminOrYk(groups) || isLeader(groups) || roles.includes('certificate:template:manage');
}

export function canEditCertificateTemplateForTeam(
  groups: readonly string[],
  roles: readonly string[],
  ownerTeam: string,
): boolean {
  if (!ownerTeam) return isAdminOrYk(groups);
  return canUseCertificateRoleForTeam(groups, roles, ownerTeam, 'certificate:template:manage');
}
