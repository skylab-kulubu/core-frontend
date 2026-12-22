import { ProblemError } from '@/lib/api/core';
import {
  decisionLines,
  minutesAbsence,
  minutesBody,
  minutesForm,
  minutesProblemMessage,
  minutesRefusal,
  rebaseMinutes,
  requestKeys,
  sameWritten,
} from '@/lib/team-minutes';
import { lineName } from '@/lib/team-workspace';
import { ERASED, REMOVED, minutes } from '@/test/team-minutes';

const NOW = new Date('2026-12-01T14:00:00Z');

describe('a person without a name', () => {
  it('says which of the two reasons it is, never "Adsız"', () => {
    expect(lineName(ERASED)).toBe('Silinmiş kullanıcı');
    expect(lineName(REMOVED)).toBe('Adı artık saklanmıyor');
  });
});

describe('minutesRefusal', () => {
  const startsAt = '2026-12-01T15:00:00Z';
  it('waits for the start, or for the attendance to open', () => {
    expect(minutesRefusal({ status: 'scheduled', startsAt }, NOW)).toMatch(/başlayınca/);
    expect(minutesRefusal({ status: 'open', startsAt }, NOW)).toBeNull();
    expect(
      minutesRefusal({ status: 'scheduled', startsAt }, new Date('2026-12-01T15:00:00Z')),
    ).toBeNull();
    expect(minutesRefusal({ status: 'cancelled', startsAt }, NOW)).toMatch(/iptal/);
  });
});

describe('minutesAbsence', () => {
  it('tells minutes not published from a core that has none', () => {
    const code = (c?: string) => new ProblemError(404, 'Not Found', { code: c });
    expect(minutesAbsence(code('minutes_not_published'))).toBe('unpublished');
    expect(minutesAbsence(code())).toBe('off');
    expect(minutesAbsence(new ProblemError(500, 'x'))).toBeNull();
    expect(minutesAbsence(new TypeError('Failed to fetch'))).toBeNull();
  });
});

describe('minutesBody', () => {
  const form = { notes: 'not', decisions: ' bir \n\n iki\r\n', chairId: 'u1' };

  it('writes the version, one decision to a line and the chair', () => {
    expect(minutesBody(form, 4)).toEqual({
      body: { version: 4, notes: 'not', decisions: ['bir', 'iki'], chairId: 'u1' },
    });
  });

  it('sends the chair it read back, and names nobody only when none is chosen', () => {
    const read = minutesForm(minutes());
    expect(minutesBody(read, 3)).toMatchObject({ body: { chairId: 'u1' } });
    const nobody = minutesBody({ ...read, chairId: '' }, 3);
    expect('body' in nobody && 'chairId' in nobody.body).toBe(false);
  });

  it('says what to shorten', () => {
    expect(minutesBody({ ...form, notes: 'x'.repeat(20_001) }, 0)).toEqual({
      error: 'Notlar en çok 20.000 karakter olabilir.',
    });
    expect(minutesBody({ ...form, decisions: 'x\n'.repeat(51) }, 0)).toEqual({
      error: 'En çok 50 karar yazılabilir.',
    });
    expect(minutesBody({ ...form, decisions: `kısa\n${'x'.repeat(501)}` }, 0)).toEqual({
      error: '2. karar en çok 500 karakter olabilir.',
    });
    // Characters, as core counts them, not UTF-16 units
    expect(minutesBody({ ...form, decisions: '🚀'.repeat(500) }, 0)).toHaveProperty('body');
  });

  it('reads decisions back as they were', () => {
    expect(decisionLines(minutesForm(minutes()).decisions)).toEqual(minutes().decisions);
  });
});

describe('rebaseMinutes', () => {
  it('keeps what the writer typed and takes the rest from the newer text', () => {
    const base = { notes: 'a', decisions: 'x', chairId: 'u1' };
    expect(
      rebaseMinutes(
        base,
        { ...base, notes: 'benim' },
        { notes: 'onun', decisions: 'x\ny', chairId: 'u2' },
      ),
    ).toEqual({ notes: 'benim', decisions: 'x\ny', chairId: 'u2' });
  });
});

describe('requestKeys', () => {
  const setup = () => {
    let n = 0;
    return requestKeys(() => `k${++n}`);
  };

  it('repeats the same body with the same key after a lost answer', () => {
    const keys = setup();
    expect(keys.keyFor({ title: 'a' })).toBe('k1');
    keys.settle(new TypeError('Failed to fetch'));
    expect(keys.keyFor({ title: 'a' })).toBe('k1');
    keys.settle(new ProblemError(503, 'x'));
    expect(keys.keyFor({ title: 'a' })).toBe('k1');
  });

  it('takes a new key for another body, and once core answered', () => {
    const keys = setup();
    expect(keys.keyFor({ title: 'a' })).toBe('k1');
    keys.settle(new TypeError('Failed to fetch'));
    expect(keys.keyFor({ title: 'b' })).toBe('k2');
    keys.settle(new ProblemError(409, 'x', { code: 'idempotency_conflict' }));
    expect(keys.keyFor({ title: 'b' })).toBe('k3');
    keys.settle();
    expect(keys.keyFor({ title: 'b' })).toBe('k4');
  });
});

describe('minutesProblemMessage', () => {
  it.each([
    ['minutes_changed', /bu arada değişti/],
    ['minutes_published', /zaten yayımlanmış/],
    ['minutes_empty', /boş/],
    ['meeting_not_begun', /başlayınca/],
    ['meeting_cancelled', /iptal/],
    ['too_many_decisions', /En çok 50 karar/],
    ['idempotency_conflict', /Yeniden dene/],
    ['task_due_passed', /İleri bir tarih/],
    ['people_invalid', /kapsamında değil/],
  ])('says %s in Turkish', (code, text) => {
    expect(minutesProblemMessage(new ProblemError(409, 'x', { code }), 'Olmadı')).toMatch(text);
  });

  it('names the chair when it is they who left the Team', () => {
    const error = new ProblemError(400, 'x', {
      code: 'people_invalid',
      fields: { field: 'chairId' },
    });
    expect(minutesProblemMessage(error, 'Olmadı')).toMatch(/Yöneten/);
  });
});

it('knows its own text as core cleaned it', () => {
  const typed = { notes: 'bir\r\niki \n', decisions: ' x \n\ny', chairId: 'u1' };
  expect(sameWritten(typed, { notes: 'bir\niki', decisions: 'x\ny', chairId: 'u1' })).toBe(true);
  expect(sameWritten(typed, { notes: 'bir\niki', decisions: 'x\ny', chairId: '' })).toBe(false);
  expect(sameWritten(typed, { notes: 'bir', decisions: 'x\ny', chairId: 'u1' })).toBe(false);
});
