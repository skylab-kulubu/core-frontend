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

export const GROUP_TEXTS = [
  { key: 'display_name_tr', label: 'Görünen ad (Türkçe)', multiline: false },
  { key: 'display_name_en', label: 'Görünen ad (İngilizce)', multiline: false },
  { key: 'description_tr', label: 'Açıklama (Türkçe)', multiline: true },
  { key: 'description_en', label: 'Açıklama (İngilizce)', multiline: true },
] as const;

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

export function isKnownGroupAttr(key: string): boolean {
  return knownKeys.has(key) || isTeamSettingAttr(key) || isRetiredGroupAttr(key);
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
