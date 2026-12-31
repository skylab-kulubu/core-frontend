import { fold } from '@/lib/fold';

/** Whether a field holds the query, folded; a person's name goes in as one field (`personFields`). */
export function matchesQuery(
  query: string,
  ...haystacks: Array<string | number | boolean | null | undefined>
): boolean {
  const q = fold(query.trim());
  if (!q) return true;
  return haystacks.some((part) => fold(String(part ?? '')).includes(q));
}

/** What a person is searched by: the full name in one field, so "Ayşe Yılmaz" is found, and the address. */
export function personFields(person: {
  firstName?: string;
  lastName?: string;
  email?: string;
}): [string, string | undefined] {
  return [`${person.firstName ?? ''} ${person.lastName ?? ''}`, person.email];
}

export function emptyListCopy(opts: {
  none: string;
  noneMatch: string;
  query?: string;
  filtered?: boolean;
}): string {
  if (opts.query?.trim() || opts.filtered) return opts.noneMatch;
  return opts.none;
}

export function paginateRows<T>(
  rows: readonly T[],
  page: number,
  pageSize = 10,
): { page: number; totalPages: number; total: number; slice: T[] } {
  const total = rows.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const start = (safePage - 1) * pageSize;
  return {
    page: safePage,
    totalPages,
    total,
    slice: rows.slice(start, start + pageSize),
  };
}
