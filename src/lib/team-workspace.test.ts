import { ProblemError } from '@/lib/api/core';
import type { AttendanceRate } from '@/lib/api/workspaces';
import {
  attendanceLabel,
  checkInFailure,
  checkInUrl,
  dayLabel,
  formatCode,
  meetingProblemMessage,
  istanbulLocalToIso,
  isoToIstanbulLocal,
  normalizeCheckInCode,
  ratePercent,
  rateFor,
  readsClubOverview,
  scopeLabel,
  shortWhen,
  workspaceTeams,
} from './team-workspace';

const problem = (status: number, code: string, fields: Record<string, unknown> = {}) =>
  new ProblemError(status, 'x', { code, fields });

describe('the check-in code', () => {
  it('takes six digits typed with spaces or a dash, nothing else', () => {
    expect(normalizeCheckInCode('482 913')).toBe('482913');
    expect(normalizeCheckInCode(' 482-913 ')).toBe('482913');
    expect(normalizeCheckInCode('48291')).toBeNull();
    expect(normalizeCheckInCode('48291a')).toBeNull();
    expect(normalizeCheckInCode('4829131')).toBeNull();
  });

  it('is shown in two groups of three, as the room reads it', () => {
    expect(formatCode('482913')).toBe('482 913');
  });

  it('rides in the QR as the panel’s check-in address, with no person in it', () => {
    expect(checkInUrl('https://admin.example/', '482913')).toBe(
      'https://admin.example/my-work/check-in?code=482913',
    );
  });
});

describe('checkInFailure', () => {
  it('says each of core’s refusals in the member’s words', () => {
    expect(checkInFailure(problem(422, 'code_invalid')).message).toMatch(/açık bir toplantının/);
    expect(checkInFailure(problem(422, 'code_expired')).message).toMatch(/süresi geçti/);
    expect(checkInFailure(problem(409, 'meeting_closed')).message).toMatch(/kapandı/);
    expect(checkInFailure(problem(403, 'not_in_scope')).message).toMatch(/alt ekibinin değil/);
    expect(checkInFailure(problem(404, '')).message).toBe('Yoklama şu an kapalı.');
    // An account being erased: refused while the attendance is open too (core #510)
    expect(checkInFailure(problem(409, 'not_expected')).message).toBe(
      'Bu toplantıda yoklaman alınamıyor.',
    );
  });

  it('says a manager’s mark of someone the meeting does not take', () => {
    expect(meetingProblemMessage(problem(409, 'not_expected'), 'x')).toBe(
      'Bu kişi bu toplantıda işaretlenemez.',
    );
  });

  it('waits as long as core says after five wrong codes', () => {
    const failure = checkInFailure(problem(429, 'rate_limited', { retryAfterSeconds: 250 }));
    expect(failure.message).toBe('Çok fazla yanlış kod. 5 dakika sonra yeniden dene.');
    expect(failure.retryAfterSeconds).toBe(250);
  });

  it('offers the two meetings a code is open at', () => {
    const options = [
      { id: 'm1', title: 'A', startsAt: '', endsAt: '', team: { id: 't', code: 'T', path: '' } },
    ];
    const failure = checkInFailure(problem(409, 'ambiguous', { options }));
    expect(failure.options).toEqual(options);
  });
});

describe('times, in Istanbul', () => {
  it('writes a check-in with its time', () => {
    expect(attendanceLabel('present', '2026-12-02T15:04:00Z')).toBe('Var · 18:04');
    expect(attendanceLabel('late', '2026-12-02T15:12:00Z')).toBe('Geç · 18:12');
    expect(attendanceLabel('excused', '2026-12-02T15:12:00Z')).toBe('Mazeretli');
    expect(attendanceLabel('pending')).toBe('Bekleniyor');
  });

  it('names today and tomorrow, else the day', () => {
    const now = new Date('2026-12-02T09:00:00Z');
    expect(dayLabel('2026-12-02T15:00:00Z', now)).toBe('Bugün');
    expect(dayLabel('2026-12-03T15:00:00Z', now)).toBe('Yarın');
    expect(dayLabel('2026-12-04T16:00:00Z', now)).toBe('Cuma 4 Aralık');
  });

  it('reads a form’s day and time as Istanbul’s and back', () => {
    expect(istanbulLocalToIso('2026-12-02T18:00')).toBe('2026-12-02T15:00:00.000Z');
    expect(istanbulLocalToIso('')).toBeUndefined();
    expect(isoToIstanbulLocal('2026-12-02T15:00:00Z')).toBe('2026-12-02T18:00');
  });
});

describe('the rate', () => {
  const rate = (seasonId: string | null, value: number | null): AttendanceRate => ({
    teamId: 't',
    seasonId,
    present: 1,
    late: 0,
    excused: 0,
    absent: 0,
    rate: value,
  });

  it('is the one core marks as this Season’s, whatever the meetings and Seasons say', () => {
    const marked = [
      { ...rate('old', 0.5), current: false },
      { ...rate('now', 0.9), current: true },
    ];
    expect(rateFor('t', marked, [{ teamId: 't', seasonId: 'old' }])?.rate).toBe(0.9);
    const seasons = [{ id: 'old', active: true, startDate: '2025-09-15T00:00:00Z' }];
    expect(rateFor('t', marked, [], seasons)?.rate).toBe(0.9);
    // Marked, but nothing this Season yet: none, not the last Season's
    expect(rateFor('t', [{ ...rate('old', 0.5), current: false }], [], seasons)).toBeUndefined();
  });

  it('is this Season’s: the one the Team’s meetings fall in', () => {
    const rates = [rate('old', 0.5), rate('now', 0.9)];
    expect(rateFor('t', rates, [{ teamId: 't', seasonId: 'now' }])?.rate).toBe(0.9);
    expect(rateFor('t', [rate('old', 0.5)], [])?.rate).toBe(0.5);
    expect(rateFor('x', rates, [])).toBeUndefined();
  });

  it('without meetings, is the active Season’s, else the one that started last', () => {
    // core lists the Seasons in no order of time
    const rates = [rate('now', 0.9), rate('old', 0.5)];
    const seasons = [
      { id: 'old', active: false, startDate: '2025-09-15T00:00:00Z' },
      { id: 'now', active: true, startDate: '2026-09-15T00:00:00Z' },
    ];
    expect(rateFor('t', rates, [], seasons)?.rate).toBe(0.9);
    const none = seasons.map((season) => ({ ...season, active: false }));
    expect(rateFor('t', [rate('old', 0.5), rate('now', 0.9)], [], none)?.rate).toBe(0.9);
    // Several rates and nothing to tell them apart: none rather than a guess
    expect(rateFor('t', rates, [])).toBeUndefined();
  });

  it('is none at a new Season’s start, not the last Season’s', () => {
    const seasons = [
      { id: 'old', active: false, startDate: '2025-09-15T00:00:00Z' },
      { id: 'now', active: true, startDate: '2026-09-15T00:00:00Z' },
    ];
    expect(rateFor('t', [rate('old', 0.5)], [], seasons)).toBeUndefined();
    expect(rateFor('t', [rate('old', 0.5)], [{ teamId: 't', seasonId: 'now' }])).toBeUndefined();
  });

  it('is a whole percent, none with nothing to divide', () => {
    expect(ratePercent(rate(null, 0.818))).toBe(82);
    expect(ratePercent(rate(null, null))).toBeNull();
  });
});

describe('scopeLabel', () => {
  const summary = {
    team: { id: 't', code: 'AIRLAB', path: '/UYELER/ARGE/AIRLAB' },
    subTeams: [{ id: 'cv', code: 'CV', path: '', canManage: true }],
  };

  it('names the whole Team or its Sub-teams', () => {
    expect(scopeLabel([], summary)).toBe('Bütün ekip');
    expect(scopeLabel(['t'], summary)).toBe('Bütün ekip');
    expect(scopeLabel(['cv'], summary)).toBe('CV');
  });
});

describe('workspaceTeams', () => {
  const team = { id: 't', code: 'AIRLAB', path: '/UYELER/ARGE/AIRLAB', role: 'member' as const };

  it('lists the person’s workspaces unless the switch is off or core is unread', () => {
    const ready = (mode: 'off' | 'pilot' | 'on') => ({
      status: 'ready' as const,
      data: { workspace: { mode, teams: [team], clubOverview: false } },
    });
    expect(workspaceTeams(ready('pilot'))).toEqual([team]);
    expect(workspaceTeams(ready('off'))).toEqual([]);
    expect(workspaceTeams({ status: 'ready', data: {} })).toEqual([]);
    expect(workspaceTeams({ status: 'failed' })).toEqual([]);
  });
});

describe('readsClubOverview', () => {
  it('needs core to serve the overview, not only to let the person read it', () => {
    const read = (clubOverview: boolean, features?: { clubOverview: boolean }) =>
      readsClubOverview({
        status: 'ready',
        data: { workspace: { mode: 'on', teams: [], clubOverview }, features },
      });
    expect(read(true, { clubOverview: true })).toBe(true);
    expect(read(true)).toBe(false);
    expect(read(true, { clubOverview: false })).toBe(false);
    expect(read(false, { clubOverview: true })).toBe(false);
  });
});

describe('shortWhen', () => {
  it('writes a start in few words for a phone’s row', () => {
    const now = new Date('2026-12-02T09:00:00Z');
    expect(shortWhen('2026-12-02T15:00:00Z', now)).toBe('Bugün 18:00');
    expect(shortWhen('2026-12-03T12:00:00Z', now)).toBe('Yarın 15:00');
    expect(shortWhen('2026-12-08T15:00:00Z', now)).toBe('8 Aralık 18:00');
  });
});
