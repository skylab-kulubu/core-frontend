import { asHitList, hitUserLabel, hitWhen } from '@/lib/api/urls';
import {
  checkInSuccessLine,
  defaultDoorSessionId,
  doorSessionLabel,
  doorSessionTiming,
  resolveDoorTicket,
  doorConflict,
  scanRefusal,
} from '@/lib/door-check-in';
import { ProblemError } from '@/lib/api/core';
import type { Ticket } from '@/lib/api/tickets';
import type { Person } from '@/lib/api/identity';

const member: Ticket = {
  id: 't-member',
  eventId: 'e1',
  ticketType: 'REGISTERED',
  ownerId: 'u1',
  checkIns: [],
  createdAt: '2026-09-19T08:05:00.000Z',
  updatedAt: '2026-09-19T08:05:00.000Z',
};

const guest: Ticket = {
  id: 't-guest',
  eventId: 'e1',
  ticketType: 'GUEST',
  guestFirstName: 'Ada',
  guestLastName: 'Lovelace',
  guestEmail: 'ada@example.com',
  checkIns: [],
  createdAt: '2026-09-19T08:05:00.000Z',
  updatedAt: '2026-09-19T08:05:00.000Z',
};

const people = new Map<string, Person>([
  ['u1', { id: 'u1', email: 'grace@skylab.com', firstName: 'Grace', lastName: 'Hopper' }],
]);

describe('resolveDoorTicket', () => {
  it('resolves a member by PersonPick id, not a pasted UUID as the primary key', () => {
    expect(resolveDoorTicket({ tickets: [member, guest], people, personId: 'u1' })?.id).toBe(
      't-member',
    );
  });

  it('resolves a guest by email', () => {
    expect(
      resolveDoorTicket({ tickets: [member, guest], people, email: 'ada@example.com' })?.id,
    ).toBe('t-guest');
  });

  it('resolves a guest by typed name', () => {
    expect(resolveDoorTicket({ tickets: [member, guest], people, email: 'Ada Lovelace' })?.id).toBe(
      't-guest',
    );
  });

  it('does not resolve a partial or ambiguous typed name', () => {
    const duplicate: Ticket = {
      ...guest,
      id: 't-guest-2',
      guestEmail: 'ada.duplicate@example.com',
    };
    expect(resolveDoorTicket({ tickets: [member, guest], people, email: 'Ada' })).toBeUndefined();
    expect(
      resolveDoorTicket({ tickets: [member, guest, duplicate], people, email: 'Ada Lovelace' }),
    ).toBeUndefined();
  });

  it('does not throw when a roster person is missing email', () => {
    const sparse = new Map<string, Person>([
      ['u1', { id: 'u1', firstName: 'Grace', lastName: 'Hopper' } as Person],
    ]);
    expect(
      resolveDoorTicket({ tickets: [member, guest], people: sparse, email: 'grace@skylab.com' }),
    ).toBeUndefined();
  });
});

describe('checkInSuccessLine', () => {
  it('shows name, session, and time instead of a check-in UUID', () => {
    expect(
      checkInSuccessLine({
        name: 'Grace Hopper',
        sessionTitle: 'Açılış',
        createdAt: new Date(2026, 8, 19, 9, 4, 0).toISOString(),
        now: new Date(2026, 8, 19, 10, 0, 0),
      }),
    ).toBe('Grace Hopper · Açılış · Bugün, 09:04');
  });
});

describe('hitWhen', () => {
  it('uses the canonical createdAt field', () => {
    expect(hitWhen({ createdAt: '2026-09-19T08:05:00.000Z' })).toBe('2026-09-19T08:05:00.000Z');
  });
});

describe('asHitList', () => {
  it('turns a null hits body into an empty list', () => {
    expect(asHitList(null)).toEqual([]);
    expect(asHitList(undefined)).toEqual([]);
  });
});

describe('hitUserLabel', () => {
  it('treats empty userId as a public click', () => {
    expect(hitUserLabel({ userId: '' })).toBe('—');
    expect(hitUserLabel({})).toBe('—');
  });

  it('shows the userId when the hop already carried one', () => {
    expect(hitUserLabel({ userId: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' })).toBe(
      'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
    );
  });
});

describe('defaultDoorSessionId', () => {
  // Istanbul wall-clock times, so the tests hold whatever TZ the runner uses.
  const at = (hour: number, day = 12) =>
    `2026-10-${day}T${String(hour).padStart(2, '0')}:00:00+03:00`;
  const opening = { id: 's1', title: 'Açılış', startTime: at(10), endTime: at(11) };
  const panel = { id: 's2', title: 'Panel', startTime: at(14), endTime: at(15) };
  const dayTwo = { id: 's3', title: 'Kapanış', startTime: at(10, 13), endTime: at(11, 13) };
  const now = (hour: number, day = 12) => new Date(at(hour, day).replace(':00:00', ':30:00'));

  it('picks the only session even without times', () => {
    expect(defaultDoorSessionId([{ id: 's1', title: 'Açılış' }], now(9))).toBe('s1');
  });

  it('picks the session running now, not the first one', () => {
    expect(defaultDoorSessionId([opening, panel, dayTwo], now(14))).toBe('s2');
  });

  it("picks today's next session between sessions", () => {
    expect(defaultDoorSessionId([dayTwo, panel, opening], now(9))).toBe('s1');
    expect(defaultDoorSessionId([opening, panel, dayTwo], now(12))).toBe('s2');
  });

  it('leaves the choice to the operator when nothing runs now or later today', () => {
    expect(defaultDoorSessionId([opening, panel, dayTwo], now(16))).toBe('');
    expect(defaultDoorSessionId([opening, panel, dayTwo], now(9, 11))).toBe('');
    expect(
      defaultDoorSessionId([
        { id: 's1', title: 'Açılış' },
        { id: 's2', title: 'Panel' },
      ]),
    ).toBe('');
  });

  it('leaves the choice to the operator when two sessions run at once', () => {
    expect(
      defaultDoorSessionId([opening, { ...panel, startTime: at(10), endTime: at(12) }], now(10)),
    ).toBe('');
  });

  it('leaves the choice to the operator when the next two sessions start together', () => {
    const otherRoom = { ...panel, id: 's4', title: 'Atölye (B salonu)' };
    expect(defaultDoorSessionId([opening, panel, otherRoom], now(12))).toBe('');
    expect(defaultDoorSessionId([opening, panel, otherRoom, dayTwo], now(9))).toBe('s1');
  });

  it('never defaults to a cancelled session', () => {
    const cancelledPanel = { ...panel, cancelled: true };
    expect(defaultDoorSessionId([opening, cancelledPanel], now(14))).toBe('s1');
    expect(defaultDoorSessionId([{ ...opening, cancelled: true }], now(10))).toBe('');
    expect(defaultDoorSessionId([opening, cancelledPanel, dayTwo], now(12))).toBe('');
  });

  it("decides 'today' in Istanbul, not in the device's time zone", () => {
    // 00:30 in Istanbul on the 13th is still the 12th in UTC; the 10:00 session is today's next.
    expect(defaultDoorSessionId([opening, dayTwo], new Date('2026-10-12T21:30:00Z'))).toBe('s3');
    // 23:30 on the 12th in Istanbul: the 13th's session is tomorrow, not "later today".
    expect(defaultDoorSessionId([opening, dayTwo], new Date('2026-10-12T20:30:00Z'))).toBe('');
  });
});

describe('doorSessionLabel', () => {
  it('adds the Istanbul day and start time so same-named sessions differ', () => {
    expect(
      doorSessionLabel({ id: 's1', title: 'Yoklama', startTime: '2026-10-12T06:05:00Z' }),
    ).toBe('Yoklama · 12 Eki 09:05');
    expect(doorSessionLabel({ id: 's2', title: 'Yoklama' })).toBe('Yoklama');
    expect(doorSessionLabel({ id: 's3', title: 'Panel', cancelled: true })).toBe('Panel · iptal');
  });
});

describe('doorSessionTiming', () => {
  const session = {
    id: 's1',
    title: 'Panel',
    startTime: '2026-10-12T14:00:00+03:00',
    endTime: '2026-10-12T15:00:00+03:00',
  };

  it('says nothing while the session runs or when its times are unknown', () => {
    expect(doorSessionTiming(session, new Date('2026-10-12T14:30:00+03:00'))).toBeNull();
    expect(doorSessionTiming({ id: 's2', title: 'Panel' })).toBeNull();
    expect(doorSessionTiming(undefined)).toBeNull();
  });

  it('notes a session that has not started, has ended, or was cancelled', () => {
    expect(doorSessionTiming(session, new Date('2026-10-12T13:00:00+03:00'))).toBe(
      'Bu oturum henüz başlamadı (başlangıç 14:00); misafir QR’ı şimdiden açık.',
    );
    expect(doorSessionTiming(session, new Date('2026-10-12T16:00:00+03:00'))).toBe(
      'Bu oturum bitti (bitiş 15:00); misafir QR’ı bitişten 12 saat sonrasına kadar açık.',
    );
    expect(doorSessionTiming(session, new Date('2026-10-13T09:00:00+03:00'))).toBe(
      'Bu oturum bitti (bitiş 12 Eki 15:00); misafir QR’ı kapandı.',
    );
    expect(doorSessionTiming({ ...session, cancelled: true })).toBe('Bu oturum iptal edildi.');
  });

  it('says whether the guest QR is open: 12 hours before the start until 12 hours after the end', () => {
    // 02:00 is exactly 12 hours before the 14:00 start; 03:00 the next day, 12 hours after the end.
    expect(doorSessionTiming(session, new Date('2026-10-12T01:59:00+03:00'))).toBe(
      'Bu oturum henüz başlamadı (başlangıç 14:00); misafir QR’ı başlangıçtan 12 saat önce açılır.',
    );
    expect(doorSessionTiming(session, new Date('2026-10-12T02:00:00+03:00'))).toBe(
      'Bu oturum henüz başlamadı (başlangıç 14:00); misafir QR’ı şimdiden açık.',
    );
    expect(doorSessionTiming(session, new Date('2026-10-13T03:00:00+03:00'))).toBe(
      'Bu oturum bitti (bitiş 12 Eki 15:00); misafir QR’ı bitişten 12 saat sonrasına kadar açık.',
    );
    expect(doorSessionTiming(session, new Date('2026-10-13T03:01:00+03:00'))).toBe(
      'Bu oturum bitti (bitiş 12 Eki 15:00); misafir QR’ı kapandı.',
    );
  });
});

describe('scanRefusal', () => {
  const problem = (status: number, code?: string) =>
    new ProblemError(status, 'x', code ? { code } : {});

  it('says each refusal of core in the door’s words', () => {
    expect(scanRefusal(problem(409))).toMatchObject({ kind: 'already', title: 'Zaten girmiş' });
    expect(scanRefusal(problem(404))).toMatchObject({
      kind: 'refused',
      title: 'Bu etkinliğin bileti değil',
    });
    expect(scanRefusal(problem(401, 'ticket_qr_expired')).title).toBe('Biletin süresi dolmuş');
    expect(scanRefusal(problem(401, 'ticket_qr_invalid')).title).toBe('Geçersiz bilet');
    expect(scanRefusal(problem(410, 'ticket_qr_superseded')).title).toBe('Bilet yenilenmiş');
    expect(scanRefusal(problem(403, 'session_closed')).title).toBe('Oturum girişe kapalı');
    expect(scanRefusal(problem(403)).title).toBe('Yetkin yok');
    expect(scanRefusal(new Error('boom'))).toMatchObject({ kind: 'refused', title: 'Okunamadı' });
  });

  it('names why the event is closed to entry, an archived one too', () => {
    const closed = (reason: string) =>
      new ProblemError(403, 'Forbidden', { code: 'event_closed', fields: { reason } });
    expect(scanRefusal(closed('event_archived'))).toEqual({
      kind: 'refused',
      title: 'Etkinlik girişe kapalı',
      text: 'Etkinlik arşivlenmiş.',
    });
    expect(scanRefusal(closed('event_ended')).text).toBe('Etkinlik bitmiş.');
    expect(scanRefusal(closed('something_new')).text).toBe('Etkinlik taslak, iptal ya da bitmiş.');
    expect(scanRefusal(problem(403, 'event_archived')).text).toBe('Etkinlik arşivlenmiş.');
    expect(scanRefusal(problem(409, 'event_archived'))).toMatchObject({
      title: 'Etkinlik girişe kapalı',
      text: 'Etkinlik arşivlenmiş.',
    });
  });

  it('keeps amber for "already in" alone: every other 409 is a red refusal', () => {
    expect(scanRefusal(problem(409, 'ticket_cancelled'))).toMatchObject({
      kind: 'refused',
      title: 'Bilet iptal edilmiş',
    });
    expect(scanRefusal(problem(409, 'ticket_waitlisted'))).toMatchObject({
      kind: 'refused',
      title: 'Bilet bekleme listesinde',
    });
    expect(scanRefusal(problem(409, 'something_new'))).toMatchObject({ kind: 'refused' });
  });
});

describe('doorConflict', () => {
  it('reads core’s 409s on the door’s ways in', () => {
    expect(doorConflict(new ProblemError(409, 'Conflict'))).toMatchObject({
      kind: 'already',
      text: 'Bu kişi bu oturuma zaten girmiş.',
    });
    expect(doorConflict(new ProblemError(409, 'Conflict', { code: 'ticket_cancelled' }))).toEqual({
      kind: 'refused',
      title: 'Bilet iptal edilmiş',
      text: 'Bu bilet kapıdan geçmez.',
    });
    expect(doorConflict(new ProblemError(409, 'Ambiguous Match'))).toEqual({
      kind: 'refused',
      title: 'Birden fazla kişi',
      text: 'Bu adla birden fazla kayıt var; e-posta ile dene.',
    });
    expect(doorConflict(new ProblemError(404, 'Not Found'))).toBeNull();
    expect(doorConflict(new Error('boom'))).toBeNull();
  });

  it('reads the codes core gives its bare 409s (core docs/problem-codes.md)', () => {
    expect(doorConflict(new ProblemError(409, 'Conflict', { code: 'already_checked_in' }))).toEqual(
      {
        kind: 'already',
        title: 'Zaten girmiş',
        text: 'Bu kişi bu oturuma zaten girmiş.',
      },
    );
    expect(
      doorConflict(new ProblemError(409, 'Ambiguous Match', { code: 'ambiguous_match' })),
    ).toEqual({
      kind: 'refused',
      title: 'Birden fazla kişi',
      text: 'Bu adla birden fazla kayıt var; e-posta ile dene.',
    });
    expect(
      scanRefusal(new ProblemError(409, 'Conflict', { code: 'already_checked_in' })),
    ).toMatchObject({ kind: 'already', title: 'Zaten girmiş' });
  });
});
