import { matchesQuery } from '@/lib/list-query';

export function pickerMatch(query: string, ...fields: Array<string | undefined>): boolean {
  return matchesQuery(query, ...fields);
}

export function roleKey(role: { clientId: string; role: string }): string {
  return `${role.clientId}:${role.role}`;
}
