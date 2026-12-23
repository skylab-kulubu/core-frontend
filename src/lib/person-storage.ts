/**
 * The tab's storage for one person's unsaved work under `prefix` (it ends with a colon). Each
 * key carries the person, so whoever signs in next in the same tab does not find it; keys of
 * the prefix without a person, as the panel once wrote them, are removed unread. Null without a
 * person or a window: nothing is read or kept.
 */
export type PersonStorage = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  /** The person's own keys, without the person. */
  keys(): string[];
};

export function personStorage(prefix: string, person: string | undefined): PersonStorage | null {
  if (typeof window === 'undefined' || !person) return null;
  const owned = `${prefix}@${person}:`;
  const at = (key: string) => owned + key.slice(prefix.length);
  const stored = () => {
    try {
      const tab = window.sessionStorage;
      return Array.from({ length: tab.length }, (_, index) => tab.key(index) ?? '');
    } catch {
      return [];
    }
  };
  for (const key of stored()) {
    if (key.startsWith(prefix) && !key.startsWith(`${prefix}@`)) {
      window.sessionStorage.removeItem(key);
    }
  }
  return {
    getItem: (key) => window.sessionStorage.getItem(at(key)),
    setItem: (key, value) => window.sessionStorage.setItem(at(key), value),
    removeItem: (key) => window.sessionStorage.removeItem(at(key)),
    keys: () =>
      stored()
        .filter((key) => key.startsWith(owned))
        .map((key) => prefix + key.slice(owned.length)),
  };
}
