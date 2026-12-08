// The people the panel's role tests sign in as: each persona's Keycloak groups and
// core client roles, as the access token carries them. One place, so a test that asks
// "what does DK see here?" uses the same DK as every other test.
//
// Team paths follow the club's tree: /UYELER/<area>/<team>, its Leaders in LIDERLER (or
// KOORDINATORLER) under it. The Privileged roots are /ADMIN, /YK, /DK and the same under
// /UYELER (core, ADR 0065 decision 6).

export type Persona = {
  /** Short name used in test titles. */
  name: string;
  groups: string[];
  /** core's client roles (resource_access.core.roles). */
  roles: string[];
};

export const TEAM = 'AIRLAB';
export const OTHER_TEAM = 'ROBOTLAB';

export const personas = {
  admin: { name: 'ADMIN', groups: ['/ADMIN'], roles: [] },
  yk: { name: 'YK', groups: ['/UYELER/YK'], roles: [] },
  /** The older root, still a Privileged one for core. */
  ykRoot: { name: 'YK (kök /YK)', groups: ['/YK'], roles: [] },
  dk: { name: 'DK', groups: ['/UYELER/DK'], roles: [] },
  /** Privileged for core, but not Keycloak's sky-handoff admin group (/ADMIN only). */
  uyelerAdmin: { name: '/UYELER/ADMIN', groups: ['/UYELER/ADMIN'], roles: [] },
  leader: {
    name: 'lider',
    groups: [`/UYELER/ARGE/${TEAM}`, `/UYELER/ARGE/${TEAM}/LIDERLER`],
    roles: [],
  },
  coordinator: {
    name: 'koordinatör',
    groups: [`/UYELER/ARGE/${TEAM}`, `/UYELER/ARGE/${TEAM}/KOORDINATORLER`],
    roles: [],
  },
  /** Leads a sub-team (CV) of the team, not the team itself. */
  subTeamLeader: {
    name: 'alt ekip lideri',
    groups: [`/UYELER/ARGE/${TEAM}/CV`, `/UYELER/ARGE/${TEAM}/CV/LIDERLER`],
    roles: [],
  },
  member: { name: 'üye', groups: [`/UYELER/ARGE/${TEAM}`], roles: [] },
  /** A team named YK under an area: no Privileged root. */
  teamNamedYk: { name: '/UYELER/ARGE/YK üyesi', groups: ['/UYELER/ARGE/YK'], roles: [] },
  gecekoduMember: {
    name: 'GECEKODU üyesi',
    groups: ['/UYELER/ORGANIZASYON/GECEKODU'],
    roles: [],
  },
  certificateIssuer: {
    name: 'sertifika veren üye',
    groups: [`/UYELER/ARGE/${TEAM}`],
    roles: ['certificate:issue'],
  },
  /** An old Leader group kept beside the team: no Leader group for core (not the last segment). */
  formerLeader: {
    name: 'eski lider grubu',
    groups: [`/UYELER/ARGE/${TEAM}`, `/UYELER/ARGE/${TEAM}/LIDERLER-ESKI`],
    roles: [],
  },
  /** A group under the Leader group: core's Leader group is only the last segment. */
  leaderSubgroup: {
    name: 'lider grubunun alt grubu',
    groups: [`/UYELER/ARGE/${TEAM}/LIDERLER/ESKI`],
    roles: [],
  },
  /** The short-link app's assignment gives url:access (core's url:* roles). */
  urlUser: { name: 'kısa link kullanıcısı', groups: [], roles: ['url:access'] },
  nobody: { name: 'grupsuz', groups: [], roles: [] },
} satisfies Record<string, Persona>;

// Read-only for the tests: a test that changed a persona would change it for every other test
for (const persona of Object.values(personas)) {
  Object.freeze(persona.groups);
  Object.freeze(persona.roles);
  Object.freeze(persona);
}

export type PersonaKey = keyof typeof personas;
