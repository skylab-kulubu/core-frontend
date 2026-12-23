import { ProblemError } from '@/lib/api/core';
import {
  applyVote,
  keepOrder,
  newPollBody,
  optionBody,
  pollChanges,
  pollForm,
  pollProblemMessage,
  pollsAreOff,
} from '@/lib/team-polls';
import { choice, option, poll } from '@/test/team-polls';

const NOW = new Date('2026-12-02T09:00:00Z');

describe('applyVote', () => {
  it('counts an idea’s vote, its score and the voter', () => {
    const after = applyVote(poll(), 'o1', 1);
    expect(after.options[0]).toMatchObject({
      mine: 1,
      result: { support: 4, neutral: 1, against: 2, score: 32 },
    });
    expect(after.voters).toBe(7);
  });

  it('moves a vote and takes it back', () => {
    const voted = applyVote(poll(), 'o1', 1);
    const moved = applyVote(voted, 'o1', -1);
    expect(moved.options[0].result).toEqual({ support: 3, neutral: 1, against: 3, score: 17 });
    expect(moved.voters).toBe(7);
    expect(applyVote(moved, 'o1', null)).toEqual(poll());
  });

  it('takes the place of the vote before on a single choice only', () => {
    const single = applyVote(choice('single'), 'o2', 1);
    expect(single.options.map((o) => [o.mine, o.result?.support])).toEqual([
      [null, 2],
      [1, 2],
    ]);
    expect(single.voters).toBe(4);
    const multi = applyVote(choice('multi'), 'o2', 1);
    expect(multi.options.map((o) => o.mine)).toEqual([1, 1]);
    expect(multi.voters).toBe(4);
  });

  it('shows no count that core hides', () => {
    const hidden = poll({ resultsVisible: false, options: [option({ result: null })] });
    const after = applyVote(hidden, 'o1', 0);
    expect(after.options[0]).toMatchObject({ mine: 0, result: null });
    expect(after.voters).toBe(7);
  });

  it('changes nothing for a vote already there, or an option that is gone', () => {
    const voted = applyVote(poll(), 'o1', 1);
    expect(applyVote(voted, 'o1', 1)).toEqual(voted);
    expect(applyVote(voted, 'yok', 1)).toBe(voted);
  });
});

it('keeps the order on the screen when an answer ranks them anew', () => {
  const answer = poll({
    options: [option({ id: 'yeni' }), option({ id: 'o2' }), option({ id: 'o1' })],
  });
  expect(keepOrder(poll().options, answer).options.map((o) => o.id)).toEqual(['o1', 'o2', 'yeni']);
});

describe('newPollBody', () => {
  const form = {
    ...pollForm(null, ['cv']),
    title: ' Sıradaki proje ',
    closesLocal: '2026-12-08T21:00',
    options: 'Drone\n\n Robot kol \n',
  };

  it('writes an idea board', () => {
    expect(newPollBody(form, NOW)).toEqual({
      body: {
        title: 'Sıradaki proje',
        description: '',
        kind: 'ideas',
        closesAt: '2026-12-08T18:00:00.000Z',
        scope: ['cv'],
        membersMayAdd: true,
        resultVisibility: 'live',
        weights: { support: 10, neutral: 2, against: -5 },
        options: [{ title: 'Drone' }, { title: 'Robot kol' }],
      },
    });
  });

  it('writes a choice without weights', () => {
    const result = newPollBody(
      { ...form, kind: 'single', membersMayAdd: false, afterClose: true },
      NOW,
    );
    expect(result).toMatchObject({ body: { kind: 'single', resultVisibility: 'after_close' } });
    expect('body' in result && 'weights' in result.body).toBe(false);
  });

  it.each([
    [{ title: ' ' }, 'Başlık yaz.'],
    [{ closesLocal: '' }, 'Kapanış tarihini yaz.'],
    [{ closesLocal: '2026-12-02T11:00' }, 'Kapanış gelecekte olmalı.'],
    [{ closesLocal: '2027-12-31T11:00' }, 'Kapanış en çok 366 gün sonra olabilir.'],
    [{ kind: 'multi' as const, membersMayAdd: false, options: 'Tek' }, 'En az iki seçenek yaz.'],
    [{ options: 'x\n'.repeat(101) }, 'En çok 100 seçenek yazılabilir.'],
    [{ options: `a\n${'x'.repeat(121)}` }, '2. satır en çok 120 karakter olabilir.'],
    [
      { weights: { support: '101', neutral: '2', against: '-5' } },
      'Puanlar -100 ile 100 arasında tam sayı olmalı.',
    ],
    [
      { weights: { support: '', neutral: '2', against: '-5' } },
      'Puanlar -100 ile 100 arasında tam sayı olmalı.',
    ],
  ])('says what to correct: %j', (over, error) => {
    expect(newPollBody({ ...form, ...over }, NOW)).toEqual({ error });
  });
});

describe('pollChanges', () => {
  const start = pollForm(poll(), []);

  it('sends only what changed, a weight on its own', () => {
    expect(pollChanges(start, start, NOW)).toEqual({ body: {} });
    expect(
      pollChanges({ ...start, weights: { ...start.weights, against: '-10' } }, start, NOW),
    ).toEqual({ body: { weights: { against: -10 } } });
    expect(
      pollChanges(
        { ...start, title: 'Yeni', membersMayAdd: false, closesLocal: '2026-12-09T21:00' },
        start,
        NOW,
      ),
    ).toEqual({
      body: { title: 'Yeni', membersMayAdd: false, closesAt: '2026-12-09T18:00:00.000Z' },
    });
  });

  it('never sends weights for a choice', () => {
    const single = pollForm(choice('single'), []);
    expect(pollChanges({ ...single, afterClose: true }, single, NOW)).toEqual({
      body: { resultVisibility: 'after_close' },
    });
  });
});

it('takes an option’s link only as an http(s) address', () => {
  const form = { title: 'Drone', description: '', link: '' };
  expect(optionBody(form)).toEqual({ body: form });
  expect(optionBody({ ...form, link: 'javascript:alert(1)' })).toHaveProperty('error');
  expect(optionBody({ ...form, title: ' ' })).toEqual({ error: 'Başlık yaz.' });
});

it.each([
  ['poll_closed', 'Oylama kapandı.'],
  ['poll_archived', 'Oylama arşivde.'],
  ['poll_has_votes', 'Oy verildikten sonra sayıların görünürlüğü değişmez.'],
  ['not_in_scope', 'Bu oylamanın kapsamında değilsin.'],
  ['options_closed', 'Bu oylamaya yalnız yönetenler ekleyebilir.'],
  ['option_unknown', 'Bu seçenek kaldırılmış.'],
  ['option_has_task', 'Bu seçeneğin zaten görevi var.'],
  ['too_many_options', 'Oylamada en çok 100 seçenek olur.'],
  ['too_many_own_options', 'Bir oylamaya en çok 10 seçenek ekleyebilirsin.'],
  ['task_due_passed', 'Son tarih geçmiş. İleri bir tarih seç.'],
])('says %s in Turkish', (code, text) => {
  expect(pollProblemMessage(new ProblemError(409, 'x', { code }), 'Olmadı')).toBe(text);
});

it('tells a core without polls from one that failed', () => {
  expect(pollsAreOff(new ProblemError(404, 'Not Found'))).toBe(true);
  expect(pollsAreOff(new ProblemError(503, 'x'))).toBe(false);
  expect(pollsAreOff(new TypeError('Failed to fetch'))).toBe(false);
});
