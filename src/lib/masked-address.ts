import { matchesQuery } from '@/lib/list-query';

/** An address as core masks it: its first character, "***" and all from the "@" on. */
export function maskAddress(address: string): string {
  const text = address.trim();
  const at = text.lastIndexOf('@');
  return at > 0 ? `${[...text][0]}***${text.slice(at)}` : text;
}

/**
 * matchesQuery for rows whose address core masks. A typed address, whole or not yet, is masked the
 * same way first: ada@example.com finds a***@example.com.
 */
export function matchesMasked(
  query: string,
  address: string | undefined,
  ...rest: Array<string | undefined>
): boolean {
  return matchesQuery(query, address, ...rest) || matchesQuery(maskAddress(query), address);
}
