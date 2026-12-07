// The group rule (groups.ts) for every persona in one table: who may do what when the
// panel cannot read core's own decision (useAppCan falls back to this). Each row names
// the personas that may; every other persona may not. A new persona in
// src/test/personas.ts is checked against every row without touching this file.
import {
  canBindCertificateTemplates,
  canCheckInForEvent,
  canCheckInForTeam,
  canEditCertificateTemplateForTeam,
  canIssueCertificates,
  canManageCertificateTemplates,
  canManageCompetitors,
  canManageHandoffTargets,
  canModerateUrls,
  canReadCertificates,
  canRevokeCertificates,
  canSeeSchedulingNav,
  canUseCertificates,
  canUseCertificateWorkspace,
  canUseUrls,
  canWriteEvent,
  canWriteSeason,
  extractGroupsFromClaims,
  extractResourceRoles,
  isAdminOrYk,
  isLeader,
  isLeaderGroupPath,
  isPrivileged,
  isTeamGroupPath,
  leaderOwnerTeams,
  ownerLevels,
} from './groups';
import { OTHER_TEAM, TEAM, personas, type Persona, type PersonaKey } from '@/test/personas';

const ALL = Object.keys(personas) as PersonaKey[];
const ADMIN_YK: PersonaKey[] = ['admin', 'yk', 'ykRoot', 'uyelerAdmin'];
const PRIVILEGED: PersonaKey[] = [...ADMIN_YK, 'dk'];
const TEAM_LEADERS: PersonaKey[] = ['leader', 'coordinator'];
const ANY_LEADER: PersonaKey[] = [...TEAM_LEADERS, 'subTeamLeader'];

const RULES: Array<[string, (p: Persona) => boolean, PersonaKey[]]> = [
  ['isPrivileged', (p) => isPrivileged(p.groups), PRIVILEGED],
  ['isAdminOrYk', (p) => isAdminOrYk(p.groups), ADMIN_YK],
  ['canManageHandoffTargets (/ADMIN only)', (p) => canManageHandoffTargets(p.groups), ['admin']],
  ['isLeader', (p) => isLeader(p.groups), ANY_LEADER],
  ['canSeeSchedulingNav', (p) => canSeeSchedulingNav(p.groups), [...PRIVILEGED, ...ANY_LEADER]],
  ['canWriteSeason', (p) => canWriteSeason(p.groups), ADMIN_YK],
  [
    'canWriteEvent: create for the team',
    (p) => canWriteEvent(p.groups, TEAM, 'create'),
    [...ADMIN_YK, ...TEAM_LEADERS],
  ],
  [
    'canWriteEvent: update for the team',
    (p) => canWriteEvent(p.groups, TEAM, 'update'),
    [...ADMIN_YK, ...TEAM_LEADERS],
  ],
  [
    'canWriteEvent: delete for the team',
    (p) => canWriteEvent(p.groups, TEAM, 'delete'),
    [...ADMIN_YK, ...TEAM_LEADERS],
  ],
  [
    'canWriteEvent: create for another team',
    (p) => canWriteEvent(p.groups, OTHER_TEAM, 'create'),
    ADMIN_YK,
  ],
  // The fallback is narrower than core: with the Team tree and delegation on, core also lets
  // AIRLAB's Leaders write for its sub-team CV (ADR-0065 decision 2); the group rule cannot see
  // the tree (use-app-can.ts), so it gives CV to CV's own Leaders only.
  [
    'canWriteEvent: create for the sub-team CV',
    (p) => canWriteEvent(p.groups, 'CV', 'create'),
    [...ADMIN_YK, 'subTeamLeader'],
  ],
  [
    'canWriteEvent: create for GECEKODU (its members too)',
    (p) => canWriteEvent(p.groups, 'GECEKODU', 'create'),
    [...ADMIN_YK, 'gecekoduMember'],
  ],
  [
    'canWriteEvent: delete for GECEKODU (not its members)',
    (p) => canWriteEvent(p.groups, 'GECEKODU', 'delete'),
    ADMIN_YK,
  ],
  ['canCheckInForTeam', (p) => canCheckInForTeam(p.groups, TEAM), [...ADMIN_YK, ...TEAM_LEADERS]],
  [
    'canManageCompetitors',
    (p) => canManageCompetitors(p.groups, TEAM),
    [...ADMIN_YK, ...TEAM_LEADERS],
  ],
  ['canUseUrls', (p) => canUseUrls(p.groups, p.roles), [...PRIVILEGED, 'urlUser']],
  ['canModerateUrls', (p) => canModerateUrls(p.groups, p.roles), PRIVILEGED],
  [
    'canUseCertificates (menu)',
    (p) => canUseCertificates(p.groups, p.roles),
    [...PRIVILEGED, ...ANY_LEADER],
  ],
  [
    'canIssueCertificates',
    (p) => canIssueCertificates(p.groups, p.roles, TEAM),
    [...ADMIN_YK, ...TEAM_LEADERS, 'certificateIssuer'],
  ],
  [
    'canReadCertificates',
    (p) => canReadCertificates(p.groups, p.roles, TEAM),
    [...PRIVILEGED, ...TEAM_LEADERS, 'certificateIssuer'],
  ],
  [
    'canUseCertificateWorkspace',
    (p) => canUseCertificateWorkspace(p.groups, p.roles, TEAM),
    [...PRIVILEGED, ...TEAM_LEADERS, 'certificateIssuer'],
  ],
  [
    'canRevokeCertificates',
    (p) => canRevokeCertificates(p.groups, p.roles, TEAM),
    [...ADMIN_YK, ...TEAM_LEADERS],
  ],
  [
    'canBindCertificateTemplates',
    (p) => canBindCertificateTemplates(p.groups, p.roles, TEAM),
    [...ADMIN_YK, ...TEAM_LEADERS],
  ],
  [
    'canManageCertificateTemplates',
    (p) => canManageCertificateTemplates(p.groups, p.roles),
    [...ADMIN_YK, ...ANY_LEADER],
  ],
  [
    'canEditCertificateTemplateForTeam: the club-wide template',
    (p) => canEditCertificateTemplateForTeam(p.groups, p.roles, ''),
    ADMIN_YK,
  ],
  [
    'canEditCertificateTemplateForTeam: the team',
    (p) => canEditCertificateTemplateForTeam(p.groups, p.roles, TEAM),
    [...ADMIN_YK, ...TEAM_LEADERS],
  ],
];

describe('the group rule, persona by persona', () => {
  it('names only personas that exist', () => {
    for (const [, , allowed] of RULES) {
      for (const key of allowed) expect(ALL).toContain(key);
    }
  });

  describe.each(RULES)('%s', (_rule, decide, allowed) => {
    it.each(ALL)('%s', (key) => {
      expect(decide(personas[key])).toBe(allowed.includes(key));
    });
  });

  it('DK writes nothing: every write rule says no', () => {
    const dk = personas.dk;
    expect([
      isAdminOrYk(dk.groups),
      canWriteSeason(dk.groups),
      canWriteEvent(dk.groups, TEAM, 'create'),
      canWriteEvent(dk.groups, 'DK', 'create'),
      canCheckInForTeam(dk.groups, TEAM),
      canManageCompetitors(dk.groups, TEAM),
      canIssueCertificates(dk.groups, dk.roles, TEAM),
      canRevokeCertificates(dk.groups, dk.roles, TEAM),
      canBindCertificateTemplates(dk.groups, dk.roles, TEAM),
      canManageCertificateTemplates(dk.groups, dk.roles),
      canEditCertificateTemplateForTeam(dk.groups, dk.roles, ''),
      canManageHandoffTargets(dk.groups),
    ]).toEqual(Array(12).fill(false));
  });

  it('lets door staff check in only for the event they are assigned to', () => {
    const { groups } = personas.member;
    expect(canCheckInForEvent(groups, TEAM, 'u-1', ['u-1'])).toBe(true);
    expect(canCheckInForEvent(groups, TEAM, 'u-1', ['u-2'])).toBe(false);
    expect(canCheckInForEvent(groups, TEAM, undefined, ['u-1'])).toBe(false);
    expect(canCheckInForEvent(groups, TEAM, 'u-1')).toBe(false);
  });

  it('gives a role on its own nothing it is not for', () => {
    expect(canModerateUrls([], ['url:moderator'])).toBe(true);
    expect(canUseCertificates([], ['certificate:template:manage'])).toBe(true);
    expect(canUseCertificates([], ['certificate:binding:manage'])).toBe(true);
    // A certificate role counts only inside the Owner team
    expect(canIssueCertificates([`/UYELER/ARGE/${OTHER_TEAM}`], ['certificate:issue'], TEAM)).toBe(
      false,
    );
    expect(canRevokeCertificates([`/UYELER/ARGE/${TEAM}`], ['certificate:revoke'], TEAM)).toBe(
      true,
    );
  });
});

describe('the teams a person leads', () => {
  it('agrees with ownerLevels: the segment right above a Leader group, no Privileged root', () => {
    expect(leaderOwnerTeams(personas.leader.groups)).toEqual([TEAM]);
    expect(leaderOwnerTeams(personas.coordinator.groups)).toEqual([TEAM]);
    expect(leaderOwnerTeams(personas.subTeamLeader.groups)).toEqual(['CV']);
    expect(leaderOwnerTeams(personas.formerLeader.groups)).toEqual([]);
    expect(leaderOwnerTeams(personas.leaderSubgroup.groups)).toEqual([]);
    expect(leaderOwnerTeams(['/UYELER/DK/LIDERLER'])).toEqual([]);
    for (const persona of Object.values(personas)) {
      for (const team of leaderOwnerTeams(persona.groups)) {
        expect(ownerLevels(persona.groups, team)).toContain('LEADER');
      }
    }
  });
});

describe('group paths', () => {
  it.each([
    ['/UYELER/ARGE/AIRLAB', true],
    ['/UYELER/ARGE/AIRLAB/CV', true],
    ['/UYELER/ARGE/YK', true],
    ['/UYELER/ARGE/AIRLAB/LIDERLER', false],
    ['/UYELER/ARGE/AIRLAB/KOORDINATORLER', false],
    ['/UYELER/ARGE', false],
    ['/UYELER/YK', false],
    ['/UYELER/ADMIN/BILGI', false],
    ['/UYELER/DK/X', false],
    ['/ADMIN', false],
    ['/UYELER//AIRLAB', false],
    ['/DIGER/ARGE/AIRLAB', false],
  ])('isTeamGroupPath(%s) is %s', (path, expected) => {
    expect(isTeamGroupPath(path)).toBe(expected);
  });

  it.each([
    ['/UYELER/ARGE/AIRLAB/LIDERLER', true],
    ['/UYELER/ARGE/AIRLAB/KOORDINATORLER', true],
    ['/UYELER/ARGE/AIRLAB/CV/LIDERLER', true],
    ['/UYELER/ARGE/AIRLAB/LIDERLER/ESKI', false],
    ['/UYELER/ARGE/AIRLAB/LIDERLERX', false],
    ['/LIDERLER', false],
    ['', false],
    [undefined, false],
  ])('isLeaderGroupPath(%s) is %s', (path, expected) => {
    expect(isLeaderGroupPath(path)).toBe(expected);
  });

  it.each([
    ['/UYELER/ARGE/YK'],
    ['/UYELER/ARGE/ADMIN'],
    ['/UYELERX/YK'],
    ['/YKX'],
    ['/ADMINS'],
    ['YK'],
  ])('%s is no Privileged root', (path) => {
    expect(isPrivileged([path])).toBe(false);
  });

  it('does not take a team whose code starts the same for the Owner team', () => {
    expect(ownerLevels(['/UYELER/ARGE/AIRLAB', '/UYELER/ARGE/AIRLAB/LIDERLER'], 'AIR')).toEqual([]);
    expect(ownerLevels(['/UYELER/ARGE/AIRLAB'], '')).toEqual([]);
    expect(ownerLevels(['/UYELER/ARGE/AIRLAB/LIDERLER'], 'AIRLAB')).toEqual(['LEADER', 'MEMBER']);
    // Whole segments, as core reads them: an old or nested Leader group is no Leader group
    expect(ownerLevels(['/UYELER/ARGE/AIRLAB/LIDERLER-ESKI'], 'AIRLAB')).toEqual(['MEMBER']);
    expect(ownerLevels(['/UYELER/ARGE/AIRLAB/LIDERLER/ESKI'], 'AIRLAB')).toEqual(['MEMBER']);
    // A Privileged root names no Owner team
    expect(ownerLevels(['/UYELER/DK'], 'DK')).toEqual([]);
  });
});

describe('claims', () => {
  it('reads groups from a list, a string or nothing', () => {
    expect(extractGroupsFromClaims({ groups: ['/ADMIN', '', 3, '/UYELER/DK'] })).toEqual([
      '/ADMIN',
      '/UYELER/DK',
    ]);
    expect(extractGroupsFromClaims({ group: '/ADMIN, /UYELER/DK /YK' })).toEqual([
      '/ADMIN',
      '/UYELER/DK',
      '/YK',
    ]);
    expect(extractGroupsFromClaims({ groups: '   ' })).toEqual([]);
    expect(extractGroupsFromClaims({ groups: { '/ADMIN': true } })).toEqual([]);
    expect(extractGroupsFromClaims(null)).toEqual([]);
  });

  it('reads only core’s client roles, once each', () => {
    expect(
      extractResourceRoles({
        resource_access: {
          core: { roles: ['url:user', 'url:user', '', 7, 'certificate:issue'] },
          forms: { roles: ['forms:admin'] },
        },
        realm_access: { roles: ['offline_access'] },
      }),
    ).toEqual(['url:user', 'certificate:issue']);
    expect(extractResourceRoles({ resource_access: { forms: { roles: ['x'] } } })).toEqual([]);
    expect(extractResourceRoles({ resource_access: { core: { roles: 'url:user' } } })).toEqual([]);
    expect(extractResourceRoles(null)).toEqual([]);
  });
});
