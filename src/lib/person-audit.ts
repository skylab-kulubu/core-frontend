import type { TeamAuditRecord } from '@/lib/api/identity';
import { auditActionLabel } from '@/lib/group-page';
import { appRoleName, groupPlainName } from '@/lib/role-labels';

/** The actions that change what a person may do; an account change (a password) is not one. */
export const PERSON_ACCESS_ACTIONS = [
  'user.roles',
  'app.assign',
  'app.unassign',
  'member.add',
  'member.remove',
  'leader.add',
  'leader.remove',
  'membership.term.extend',
  'membership.term.handover',
  'membership.term.expired',
];

/** How far back the history goes, in days; none: everything. */
export const AUDIT_PERIODS = [
  { value: '', label: 'Bütün kayıtlar' },
  { value: '30', label: 'Son 30 gün' },
  { value: '90', label: 'Son 90 gün' },
  { value: '365', label: 'Son 1 yıl' },
] as const;

export function auditSince(period: string, now: Date): string | undefined {
  const days = Number(period);
  return days > 0 ? new Date(now.getTime() - days * 86_400_000).toISOString() : undefined;
}

type Side = TeamAuditRecord['before'];

/** The roles of one side of a `user.roles` row, as core writes them: "client:role". */
function roles(side: Side): string[] {
  const list = side?.roles;
  return Array.isArray(list) ? list.filter((role) => typeof role === 'string') : [];
}

/** "forms:skyforms:access": the client ends at the first colon, the role may hold more. */
function roleText(pair: string): string {
  const at = pair.indexOf(':');
  return at > 0 ? appRoleName(pair.slice(0, at), pair.slice(at + 1)) : pair;
}

function appRole(side: Side): string | null {
  return typeof side?.client === 'string' && typeof side.role === 'string'
    ? appRoleName(side.client, side.role)
    : null;
}

function groupText(row: TeamAuditRecord): string | null {
  const path = row.group?.currentPath ?? row.group?.path;
  if (!path) return null;
  const { title, detail } = groupPlainName({ name: path.split('/').at(-1) ?? path, path });
  return detail ? `${title} · ${detail}` : title;
}

/** A Leader row says which of the two it was; the list's own words speak of a Lider. */
const COORDINATOR_LABELS: Record<string, string> = {
  'leader.add': 'Koordinatör atandı',
  'leader.remove': 'Koordinatörlükten çıkarıldı',
};

/** A row on the person's own card, where the person needs no name: what they got or lost. */
export function personAuditTitle(row: TeamAuditRecord): string {
  if (row.action === 'user.roles') {
    const before = roles(row.before);
    const after = roles(row.after);
    const given = after.filter((role) => !before.includes(role)).map(roleText);
    const taken = before.filter((role) => !after.includes(role)).map(roleText);
    const parts = [
      given.length ? `Rol verildi: ${given.join(', ')}` : null,
      taken.length ? `Rol alındı: ${taken.join(', ')}` : null,
    ].filter(Boolean);
    if (parts.length) return parts.join(' · ');
  }
  const what = appRole(row.after) ?? appRole(row.before) ?? groupText(row);
  const coordinator = (row.after?.kind ?? row.before?.kind) === 'KOORDINATORLER';
  const label =
    (coordinator ? COORDINATOR_LABELS[row.action] : undefined) ?? auditActionLabel(row.action);
  return what ? `${label}: ${what}` : label;
}
