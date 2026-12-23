export const GROUP_TOGGLES = [
  {
    key: 'public_listing',
    label: 'Herkese açık üye listesi',
    hint: 'Site ve takım sayfasında üyeler görünür. Kapalıysa ekip gizlidir.',
  },
  {
    key: 'public_leaders',
    label: 'Yalnız liderler herkese açık',
    hint: 'Üye listesi gizli kalsın, koordinatörler görünsün. Açık liste zaten liderleri gösterir.',
  },
  {
    key: 'team_door_scan',
    label: 'Ekip kapı taraması',
    hint: 'Bu ekibin üyeleri kendi etkinliklerinde kapıda giriş yazabilir.',
  },
] as const;

/** `field` and `max` are core's for a Team's own texts (PATCH /v1/groups/{id}/profile). */
export const GROUP_TEXTS = [
  {
    key: 'display_name_tr',
    field: 'displayNameTr',
    label: 'Görünen ad (Türkçe)',
    max: 64,
    multiline: false,
  },
  {
    key: 'display_name_en',
    field: 'displayNameEn',
    label: 'Görünen ad (İngilizce)',
    max: 64,
    multiline: false,
  },
  {
    key: 'description_tr',
    field: 'descriptionTr',
    label: 'Açıklama (Türkçe)',
    max: 255,
    multiline: true,
  },
  {
    key: 'description_en',
    field: 'descriptionEn',
    label: 'Açıklama (İngilizce)',
    max: 255,
    multiline: true,
  },
] as const;

/** How long core counts a text: characters (code points), blanks around it aside. */
export function groupTextLength(text: string): number {
  return [...text.trim()].length;
}

/** What core keeps in no text of a Team: a control character, a line break, < or >. */
const REFUSED_CHARACTERS = /[<>\u2028\u2029\uFFFD\p{Cc}\p{Bidi_Control}]/u;

export const groupTextTooLong = (label: string, max: number) =>
  `${label} en çok ${max} karakter olabilir.`;
export const groupTextBadCharacters = (label: string) =>
  `${label}: satır sonu, < ve > gibi karakterler kullanılamaz.`;

/** Why core would refuse a Team's text; null when it takes it. */
export function groupTextProblem(
  row: Pick<(typeof GROUP_TEXTS)[number], 'label' | 'max'>,
  value: string,
): string | null {
  if (groupTextLength(value) > row.max) return groupTextTooLong(row.label, row.max);
  return REFUSED_CHARACTERS.test(value.trim()) ? groupTextBadCharacters(row.label) : null;
}

/**
 * A Team's logo, written through core's profile route. core refuses a whole-map
 * save whose value is not the Group's current one, and a map without it takes
 * the logo off, so a save carries the value as just read (keptGroupAttrs).
 */
export const TEAM_LOGO_ATTR = 'logo_media_id';

const knownKeys = new Set<string>([
  ...GROUP_TOGGLES.map((row) => row.key),
  ...GROUP_TEXTS.map((row) => row.key),
]);

/**
 * A Team's settings, written through core's settings route (not the profile
 * save, which keeps them as they are): not listed or added as extra attributes.
 */
export const TEAM_SETTING_ATTRS = [
  'team_competition_manage',
  'team_news_member_authoring',
] as const;

/** The settings' sections, for a typed attribute that belongs to one. */
export const TEAM_SETTING_SECTION: Record<(typeof TEAM_SETTING_ATTRS)[number], string> = {
  team_competition_manage: 'Yarışmalar',
  team_news_member_authoring: 'Haberler',
};

/**
 * Retired attributes core reads no more: members_manage_competitors (2026-11-23;
 * only who manages the Event adds someone else as a competitor). A Team may still
 * carry the value an older core wrote: not listed or added as an extra attribute.
 */
export const RETIRED_GROUP_ATTRS = ['members_manage_competitors'] as const;

export function isTeamSettingAttr(key: string): boolean {
  return (TEAM_SETTING_ATTRS as readonly string[]).includes(key);
}

export function isRetiredGroupAttr(key: string): boolean {
  return (RETIRED_GROUP_ATTRS as readonly string[]).includes(key);
}

/** Written elsewhere or no more: never a "Gelişmiş" row, kept as it is on a save. */
function isKeptGroupAttr(key: string): boolean {
  return key === TEAM_LOGO_ATTR || isTeamSettingAttr(key) || isRetiredGroupAttr(key);
}

export function isKnownGroupAttr(key: string): boolean {
  return knownKeys.has(key) || isKeptGroupAttr(key);
}

/** Who manages a Team's Competitions ("Yarışmaları kim yönetir"); core's values. */
export type CompetitionManagers = 'leaders' | 'members';

/**
 * team_competition_manage: all members only when it says true (case and
 * blanks aside), the Leaders otherwise; core reads it the same way.
 */
export function competitionManagers(
  attrs: Record<string, string> | undefined,
): CompetitionManagers {
  return (attrs?.team_competition_manage ?? '').trim().toLowerCase() === 'true'
    ? 'members'
    : 'leaders';
}

/** Who writes a Team's News ("Haber yazabilenler"); core's values. */
export type NewsMemberAuthoring = 'leaders' | 'members';

/**
 * team_news_member_authoring: all members only when it says members (case and blanks aside),
 * the Leaders otherwise; core reads it the same way (a missing or unknown value is leaders).
 */
export function newsMemberAuthoring(
  attrs: Record<string, string> | undefined,
): NewsMemberAuthoring {
  return (attrs?.team_news_member_authoring ?? '').trim().toLowerCase() === 'members'
    ? 'members'
    : 'leaders';
}

export function isToggleOn(attrs: Record<string, string> | undefined, key: string): boolean {
  return (attrs?.[key] ?? '').toLowerCase() === 'true';
}

export function extraGroupAttrs(attrs: Record<string, string> | undefined): Record<string, string> {
  const extra: Record<string, string> = {};
  for (const [key, value] of Object.entries(attrs ?? {})) {
    if (!knownKeys.has(key)) extra[key] = value;
  }
  return extra;
}

/** The attributes a whole-map save carries as they are. */
export function keptGroupAttrs(attrs: Record<string, string> | undefined): Record<string, string> {
  return Object.fromEntries(Object.entries(attrs ?? {}).filter(([key]) => isKeptGroupAttr(key)));
}

export function buildGroupAttrs(opts: {
  toggles: Record<string, boolean>;
  texts: Record<string, string>;
  extra: Record<string, string>;
}): Record<string, string> {
  const next: Record<string, string> = { ...opts.extra };
  for (const row of GROUP_TOGGLES) {
    if (opts.toggles[row.key]) next[row.key] = 'true';
    else delete next[row.key];
  }
  for (const row of GROUP_TEXTS) {
    const value = (opts.texts[row.key] ?? '').trim();
    if (value) next[row.key] = value;
    else delete next[row.key];
  }
  return next;
}
