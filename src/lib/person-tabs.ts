/** The person card's tabs (Kullanıcılar › kişi), in their order. */
export const PERSON_TABS = [
  { id: 'genel', label: 'Genel' },
  { id: 'gruplar', label: 'Gruplar ve yetkiler' },
  { id: 'biletler', label: 'Biletler' },
  { id: 'hesap', label: 'Hesap ve güvenlik' },
  { id: 'girisler', label: 'Oturum geçmişi' },
] as const;

export type PersonTab = (typeof PERSON_TABS)[number]['id'];

/**
 * A tab's address: Genel is the card's own address (/users/{id}, as before the tabs),
 * the others add ?tab=, so a link to the card still opens it and each tab can be shared.
 */
export function personTabHref(userId: string, tab: PersonTab): string {
  const base = `/users/${userId}`;
  return tab === 'genel' ? base : `${base}?tab=${tab}`;
}

/** The tab an address asks for, when the reader has it; Genel otherwise. */
export function personTabFrom(
  value: string | null | undefined,
  available: readonly PersonTab[],
): PersonTab {
  const tab = PERSON_TABS.find((entry) => entry.id === value)?.id;
  return tab && available.includes(tab) ? tab : 'genel';
}
