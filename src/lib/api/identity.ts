import type { ProfilePicture } from '@/lib/profile-picture';
import { coreFetch, ProblemError } from './core';

export type Group = {
  id: string;
  name: string;
  path: string;
  attributes?: Record<string, string>;
};

export type Person = ProfilePicture & {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  username?: string;
  schoolEmail?: string;
  skyNumber?: string;
  linkedin?: string;
  university?: string;
  faculty?: string;
  department?: string;
  phone?: string;
  studentCardUid?: string;
  sourceGroupId?: string;
  sourceGroupPath?: string;
  /**
   * On a Group's members alone: whether they paid this year. core leaves it out for everyone when
   * the reader may not know, no year is open or it could not be read.
   */
  yearMember?: boolean;
};

export type UserProfilePatch = {
  firstName?: string;
  lastName?: string;
  linkedin?: string;
  university?: string;
  faculty?: string;
  department?: string;
  phone?: string;
};

export type ClientRole = {
  clientId: string;
  role: string;
};

/**
 * What adding a person to a Group would warn of (GET
 * /v1/groups/{id}/member-check/{userId}). `privileged` says whether the Group
 * is a Privileged root or under one; the panel never guesses it from a name.
 */
export type MemberCheck = {
  privileged: boolean;
  ytuLinked: boolean;
  /** 'not_ytu_verified': the Group is Privileged and the person is not YTÜ-linked. */
  warnings: string[];
};

/**
 * A person the reader may add to a Group (GET
 * /v1/groups/{id}/member-candidates?q=): core's active accounts whose name
 * holds `q` (at least three characters), at most ten. The
 * address is masked (a***@example.com) unless `q` was that whole address.
 */
export type MemberCandidate = {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  profilePictureUrl?: string;
  /** The person is directly in the Group already. */
  alreadyMember: boolean;
  ytuLinked: boolean;
  /** As MemberCheck's: 'not_ytu_verified' only for a Privileged Group. */
  warnings: string[];
};

/**
 * A Team the reader manages, with the Teams below it (GET
 * /v1/users/me/managed-groups; core's team delegation, docs/team-delegation.md
 * "Managed tree"). `can` holds core's decisions for it: `group.read`,
 * `members.write`, `leaders.write`, `subteams.write`, `code.write`,
 * `team.delete`, `team.move` and `team.settings`.
 */
export type ManagedGroup = {
  id: string;
  code: string;
  path: string;
  displayName?: { tr?: string; en?: string };
  memberCount?: number;
  leaderCount?: number;
  protected?: boolean;
  can?: Record<string, boolean>;
  children?: ManagedGroup[];
};

/** What a Team says about itself, kept as its Group's attributes (core docs/team-delegation.md). */
export type TeamProfile = {
  displayNameTr: string;
  displayNameEn: string;
  descriptionTr: string;
  descriptionEn: string;
  /** Its logo's Media (purpose `team_logo`), when it has one. */
  logoMediaId?: string;
  logoUrl?: string;
};

export type TeamProfileChange = Partial<
  Record<
    'displayNameTr' | 'displayNameEn' | 'descriptionTr' | 'descriptionEn' | 'logoMediaId',
    string | null
  >
>;

/** A Team's own settings, kept as its Group's attributes (core docs/team-delegation.md). */
export type TeamSettings = {
  /** Who manages its Events' Competitions: the Leaders (default) or all its members too. */
  competitionManagers: 'leaders' | 'members';
  /**
   * Who writes its News (Haber yazabilenler): the Leaders and coordinators (default) or all its
   * members too, whose versions go to the Leaders first. Taken only while core's NEWS_WORKFLOW is on.
   */
  newsMemberAuthoring?: 'leaders' | 'members';
  /** Members add to the Team's resource library too (default on). */
  memberResources?: boolean;
};

/** A Team's Leader group: Leaders (`LIDERLER`) or Coordinators (`KOORDINATORLER`). */
export type LeaderKind = 'LIDERLER' | 'KOORDINATORLER';

/** One Leader or Coordinator of a Team (GET /v1/groups/{id}/leaders). */
export type TeamLeader = Person & { kind: string; groupId: string };

/**
 * What moving a Team would do (GET /v1/groups/{id}/move-preview): whether
 * core's rules allow it (`refusal` names the one it breaks), the paths, the
 * people in the Team and below it, the client roles the Groups above give it
 * after and before, and the new parent's Leaders.
 */
export type MovePreview = {
  allowed: boolean;
  refusal?: string;
  oldPath: string;
  newPath: string;
  members: number;
  rolesGained: string[];
  rolesLost: string[];
  newParentLeaders: number;
};

/**
 * One row of the Team audit record (GET /v1/team-audit-records; core
 * docs/team-audit.md): who changed what in a Group, and when. Readable with
 * core's `audit.read` (ADMIN, YK, DK).
 */
export type TeamAuditRecord = {
  id: string;
  occurredAt: string;
  action: string;
  outcome: 'pending' | 'ok' | 'failed' | 'denied';
  errorCode?: string | null;
  /** Who made it; `client` is what the change was made with (core's job, a Keycloak automation). */
  actor?: { id: string; displayName: string; basis: string; client?: string } | null;
  /** How it came when not directly from the panel: an Invitation, a review, Keycloak's console. */
  via?: string | null;
  target?: { id: string; displayName: string } | null;
  successor?: { id: string; displayName: string } | null;
  group?: { id: string; path: string; currentPath: string | null } | null;
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
};

export type TeamAuditPage = { items: TeamAuditRecord[]; next: string | null };

/** A person of the directory (GET /v1/users/directory): a user read's fields and when they joined. */
export type DirectoryPerson = Person & { status?: string; createdAt?: string };

/** `new`: joined this month; `no_school_email`: no school address yet. */
export type DirectoryFilter = '' | 'new' | 'no_school_email';

export type DirectoryPage = {
  items: DirectoryPerson[];
  total: number;
  page: number;
  size: number;
};

export type UserCard = Person & {
  groups?: Group[];
  inheritedRoles?: ClientRole[];
  extraRoles?: ClientRole[];
};

export const identityApi = {
  listGroups: () => coreFetch<Group[]>('/v1/groups'),
  /** `fresh`: past the read kept a moment for the page (right before a whole-map save). */
  getGroup: (id: string, fresh = false) =>
    coreFetch<Group>(`/v1/groups/${encodeURIComponent(id)}`, fresh ? { cache: 'no-store' } : {}),
  updateGroup: (id: string, body: { name?: string; attributes?: Record<string, string> }) =>
    coreFetch<Group>(`/v1/groups/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
  deleteGroup: (id: string) =>
    coreFetch<void>(`/v1/groups/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  members: (id: string) => coreFetch<Person[]>(`/v1/groups/${encodeURIComponent(id)}/members`),
  /** `unverifiedAck`: the reader confirmed the not_ytu_verified warning; core never refuses the add. */
  addMember: (
    groupId: string,
    userId: string,
    { unverifiedAck }: { unverifiedAck?: boolean } = {},
  ) =>
    coreFetch<void>(`/v1/groups/${encodeURIComponent(groupId)}/members`, {
      method: 'POST',
      body: JSON.stringify(unverifiedAck ? { userId, unverifiedAck } : { userId }),
    }),
  memberCheck: (groupId: string, userId: string) =>
    coreFetch<MemberCheck>(
      `/v1/groups/${encodeURIComponent(groupId)}/member-check/${encodeURIComponent(userId)}`,
    ),
  memberCandidates: (groupId: string, q: string) =>
    coreFetch<MemberCandidate[]>(
      `/v1/groups/${encodeURIComponent(groupId)}/member-candidates?q=${encodeURIComponent(q.trim())}`,
    ),
  removeMember: (groupId: string, userId: string) =>
    coreFetch<void>(`/v1/groups/${encodeURIComponent(groupId)}/members/${userId}`, {
      method: 'DELETE',
    }),
  managedGroups: () => coreFetch<ManagedGroup[]>('/v1/users/me/managed-groups'),
  /** A Team's own settings (PUT /v1/groups/{id}/settings): its manager or Privileged. */
  /** A field left out keeps its value (core: at least one is given). */
  setTeamSettings: (id: string, settings: Partial<TeamSettings>) =>
    coreFetch<TeamSettings>(`/v1/groups/${encodeURIComponent(id)}/settings`, {
      method: 'PUT',
      body: JSON.stringify(settings),
    }),
  /**
   * A Team's names, descriptions and logo (PATCH /v1/groups/{id}/profile): its manager or
   * Privileged. A field left out keeps its value, `null` empties it.
   */
  setTeamProfile: (id: string, change: TeamProfileChange) =>
    coreFetch<TeamProfile>(`/v1/groups/${encodeURIComponent(id)}/profile`, {
      method: 'PATCH',
      body: JSON.stringify(change),
    }),
  /**
   * Whether this core has the profile route. It only takes PATCH, so a read answers 405 where
   * the route is and 404 on an older core; any other answer counts as not known, so not there.
   */
  hasTeamProfile: (id: string): Promise<boolean> =>
    coreFetch<unknown>(`/v1/groups/${encodeURIComponent(id)}/profile`, { cache: 'no-store' }).then(
      () => false,
      (error: unknown) => error instanceof ProblemError && error.status === 405,
    ),
  /** Opens a Sub-team under the Team `parentId` (core docs/team-delegation.md "Team structure"). */
  createSubTeam: (
    parentId: string,
    body: { code: string; displayNameTr: string; displayNameEn?: string },
  ) =>
    coreFetch<Group>(`/v1/groups/${encodeURIComponent(parentId)}/children`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  changeTeamCode: (id: string, code: string) =>
    coreFetch<Group>(`/v1/groups/${encodeURIComponent(id)}/code`, {
      method: 'PUT',
      body: JSON.stringify({ code }),
    }),
  teamLeaders: (id: string) =>
    coreFetch<TeamLeader[]>(`/v1/groups/${encodeURIComponent(id)}/leaders`),
  /** core opens the Leader group when the Team has none. */
  addTeamLeader: (id: string, userId: string, kind: LeaderKind) =>
    coreFetch<void>(`/v1/groups/${encodeURIComponent(id)}/leaders`, {
      method: 'POST',
      body: JSON.stringify({ userId, kind }),
    }),
  /** `lastLeader`: the Team has no Leader or Coordinator left. */
  removeTeamLeader: (id: string, userId: string) =>
    coreFetch<{ lastLeader: boolean }>(
      `/v1/groups/${encodeURIComponent(id)}/leaders/${encodeURIComponent(userId)}`,
      { method: 'DELETE' },
    ),
  movePreview: (id: string, parentId: string) =>
    coreFetch<MovePreview>(
      `/v1/groups/${encodeURIComponent(id)}/move-preview?parentId=${encodeURIComponent(parentId)}`,
    ),
  moveTeam: (id: string, parentId: string) =>
    coreFetch<Group>(`/v1/groups/${encodeURIComponent(id)}/move`, {
      method: 'POST',
      body: JSON.stringify({ parentId }),
    }),
  groupRoles: (id: string) =>
    coreFetch<ClientRole[]>(`/v1/groups/${encodeURIComponent(id)}/client-roles`),
  setGroupRoles: (id: string, roles: ClientRole[]) =>
    coreFetch<void>(`/v1/groups/${encodeURIComponent(id)}/client-roles`, {
      method: 'PUT',
      body: JSON.stringify(roles),
    }),
  createGroup: (body: { name: string; parentId?: string }) =>
    coreFetch<Group>('/v1/groups', { method: 'POST', body: JSON.stringify(body) }),
  listUsers: (q?: string) => {
    const query = q?.trim() ? `?q=${encodeURIComponent(q.trim())}` : '';
    return coreFetch<Person[]>(`/v1/users${query}`);
  },
  /**
   * The people a search finds, by name. From core's own rows (the directory) when that is the whole
   * answer, or `limit` people are enough; else from the full search, which also knows an account
   * core has no row for yet and has no page.
   */
  searchPeople: async (q: string, limit?: number): Promise<Person[]> => {
    const { items, total } = await identityApi.userDirectory({ q, size: limit ?? 100 });
    const enough = items.length > 0 && (limit !== undefined || items.length >= total);
    const people: Person[] = enough ? items : await identityApi.listUsers(q);
    const name = (person: Person) => `${person.firstName} ${person.lastName}`;
    return [...people].sort((a, b) => name(a).localeCompare(name(b), 'tr'));
  },
  /**
   * A Group's audit rows, newest first, with every Group under it (`subtree`):
   * at most `limit` (core: 1 to 100), the next page by `cursor`.
   */
  groupAudit: (
    groupId: string,
    { actions, limit = 50, cursor }: { actions?: string[]; limit?: number; cursor?: string } = {},
  ) => {
    const query = new URLSearchParams({ groupId, subtree: 'true', limit: String(limit) });
    if (actions?.length) query.set('action', actions.join(','));
    if (cursor) query.set('cursor', cursor);
    return coreFetch<TeamAuditPage>(`/v1/team-audit-records?${query.toString()}`);
  },
  /** The audit rows about a person, newest first; `from` (RFC 3339) leaves out the older ones. */
  personAudit: (
    userId: string,
    {
      actions,
      limit = 50,
      from,
      cursor,
    }: { actions?: string[]; limit?: number; from?: string; cursor?: string } = {},
  ) => {
    const query = new URLSearchParams({ userId, limit: String(limit) });
    if (actions?.length) query.set('action', actions.join(','));
    if (from) query.set('from', from);
    if (cursor) query.set('cursor', cursor);
    return coreFetch<TeamAuditPage>(`/v1/team-audit-records?${query.toString()}`);
  },
  /**
   * The people, a page at a time, newest first (core's own rows): a search and a
   * filter on top. An older core has no such route (404); the page then falls back
   * to the latest joiners, a team and the search.
   */
  userDirectory: ({
    page = 1,
    size = 50,
    q = '',
    filter = '',
  }: {
    page?: number;
    size?: number;
    q?: string;
    filter?: DirectoryFilter;
  } = {}) => {
    const query = new URLSearchParams({ page: String(page), size: String(size) });
    if (q.trim()) query.set('q', q.trim());
    if (filter) query.set('filter', filter);
    return coreFetch<DirectoryPage>(`/v1/users/directory?${query.toString()}`);
  },
  listClientRoles: () => coreFetch<ClientRole[]>('/v1/client-roles'),
  getUser: (id: string) => coreFetch<UserCard>(`/v1/users/${id}`),
  updateUser: (id: string, body: UserProfilePatch) =>
    coreFetch<UserCard>(`/v1/users/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
  createUser: (body: { email: string; firstName: string; lastName: string }) =>
    coreFetch<Person>('/v1/users', { method: 'POST', body: JSON.stringify(body) }),
  logoutUser: (id: string) => coreFetch<void>(`/v1/users/${id}/logout`, { method: 'POST' }),
  removeExtraRole: (id: string, role: ClientRole) =>
    coreFetch<void>(
      `/v1/users/${id}/client-roles?clientId=${encodeURIComponent(role.clientId)}&role=${encodeURIComponent(role.role)}`,
      { method: 'DELETE' },
    ),
};
