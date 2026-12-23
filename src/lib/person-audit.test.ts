import type { TeamAuditRecord } from '@/lib/api/identity';
import { auditSince, personAuditTitle } from '@/lib/person-audit';

const row = (over: Partial<TeamAuditRecord>) =>
  ({ id: 'r', occurredAt: '2026-12-20T09:00:00Z', outcome: 'ok', ...over }) as TeamAuditRecord;

it('says which role was given or taken', () => {
  expect(
    personAuditTitle(
      row({ action: 'user.roles', before: { roles: ['forms:skyforms:access'] }, after: null }),
    ),
  ).toMatch(/^Rol alındı: .*Forms/);
  expect(
    personAuditTitle(row({ action: 'user.roles', after: { roles: ['yeni-uygulama:a:b'] } })),
  ).toBe('Rol verildi: yeni-uygulama: a:b');
  // Both sides, as a change of the whole list writes them: only what differs
  expect(
    personAuditTitle(
      row({
        action: 'user.roles',
        before: { roles: ['x:kalan', 'x:giden'] },
        after: { roles: ['x:kalan', 'x:gelen'] },
      }),
    ),
  ).toBe('Rol verildi: x: gelen · Rol alındı: x: giden');
  expect(personAuditTitle(row({ action: 'user.roles' }))).toBe('Kişinin rolleri değişti');
});

it('names the application role and the group', () => {
  expect(
    personAuditTitle(row({ action: 'app.unassign', before: { client: 'x', role: 'okur' } })),
  ).toBe('Uygulama rolü alındı: x: okur');
  const group = (path: string, currentPath: string | null) => ({ id: 'g', path, currentPath });
  expect(
    personAuditTitle(
      row({ action: 'leader.add', group: group('/UYELER/ARGE/ESKI', '/UYELER/ARGE/WEBLAB') }),
    ),
  ).toBe('Lider atandı: WEBLAB');
  expect(
    personAuditTitle(
      row({
        action: 'leader.remove',
        group: group('/UYELER/ARGE/WEBLAB', '/UYELER/ARGE/WEBLAB'),
        before: { kind: 'KOORDINATORLER' },
      }),
    ),
  ).toBe('Koordinatörlükten çıkarıldı: WEBLAB');
  // A Group that is gone keeps its name of then
  expect(
    personAuditTitle(row({ action: 'member.remove', group: group('/UYELER/ARGE/ESKI', null) })),
  ).toBe('Üye çıkarıldı: ESKI');
});

it('does not break on an action it does not know, nor show its code', () => {
  expect(personAuditTitle(row({ action: 'person.freeze' }))).toBe('Başka bir değişiklik');
});

it('counts the period back from now', () => {
  const now = new Date('2026-12-31T00:00:00Z');
  expect(auditSince('30', now)).toBe('2026-12-01T00:00:00.000Z');
  expect(auditSince('', now)).toBeUndefined();
});
