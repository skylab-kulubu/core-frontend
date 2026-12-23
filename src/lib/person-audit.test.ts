import type { TeamAuditRecord } from '@/lib/api/identity';
import { auditSince, personAuditSubject, personAuditTitle } from '@/lib/person-audit';

const row = (over: Partial<TeamAuditRecord>) =>
  ({ id: 'r', occurredAt: '2026-12-20T09:00:00Z', outcome: 'ok', ...over }) as TeamAuditRecord;

const said = (over: Partial<TeamAuditRecord>) => [
  personAuditTitle(row(over)),
  personAuditSubject(row(over)),
];

it('says which role was given or taken', () => {
  expect(said({ action: 'user.roles', before: { roles: ['x:okur'] }, after: null })).toEqual([
    'Rol alındı',
    'x: okur',
  ]);
  expect(said({ action: 'user.roles', after: { roles: ['yeni-uygulama:a:b', 'x:okur'] } })).toEqual(
    ['Rol verildi', 'yeni-uygulama: a:b, x: okur'],
  );
  // Both sides, as a change of the whole list writes them: only what differs
  expect(
    said({
      action: 'user.roles',
      before: { roles: ['x:kalan', 'x:giden'] },
      after: { roles: ['x:kalan', 'x:gelen'] },
    }),
  ).toEqual(['Kişinin rolleri değişti', 'Verildi: x: gelen · Alındı: x: giden']);
  expect(said({ action: 'user.roles' })).toEqual(['Kişinin rolleri değişti', null]);
});

it('names the application role, the group and who took a duty over', () => {
  expect(said({ action: 'app.unassign', before: { client: 'x', role: 'okur' } })).toEqual([
    'Uygulama rolü alındı',
    'x: okur',
  ]);
  const group = (path: string, currentPath: string | null) => ({ id: 'g', path, currentPath });
  const weblab = group('/UYELER/ARGE/ESKI', '/UYELER/ARGE/WEBLAB');
  expect(said({ action: 'leader.add', group: weblab })).toEqual(['Lider atandı', 'WEBLAB']);
  expect(
    said({ action: 'leader.remove', group: weblab, before: { kind: 'KOORDINATORLER' } }),
  ).toEqual(['Koordinatörlükten çıkarıldı', 'WEBLAB']);
  expect(
    said({
      action: 'membership.term.handover',
      group: weblab,
      successor: { id: 'u2', displayName: 'Bora Örnek' },
    }),
  ).toEqual(['Görev devredildi', 'WEBLAB · Devralan: Bora Örnek']);
  // A Group that is gone keeps its name of then
  expect(said({ action: 'member.remove', group: group('/UYELER/ARGE/ESKI', null) })).toEqual([
    'Üye çıkarıldı',
    'ESKI',
  ]);
});

it('does not break on an action it does not know, nor show its code', () => {
  expect(said({ action: 'person.freeze' })).toEqual(['Başka bir değişiklik', null]);
});

it('counts the period back from now', () => {
  const now = new Date('2026-12-31T00:00:00Z');
  expect(auditSince('30', now)).toBe('2026-12-01T00:00:00.000Z');
  expect(auditSince('', now)).toBeUndefined();
});
