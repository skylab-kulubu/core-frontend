import {
  changesParts,
  choicesOf,
  knowsQuestions,
  methodOf,
  methodsOf,
  misfits,
  restorable,
  restorableScores,
  settingsOf,
  type Question,
  type SettingsSchema,
  type Strategy,
  worthOf,
} from '@/lib/api/competition-questions';
import { ALL_RULES, MANUAL, PROBLEMS } from '@/test/competition-strategies';
import { clockText, scoringLines, stageTime } from '@/lib/competition-scoring';

const D: Question = { id: 'q4', position: 4, key: 'D', name: 'Köprüler', config: { points: 1000 } };
const words = { strategies: [MANUAL, PROBLEMS], questions: [D] };
const FIXED = { preset: 'fixed' };
const ICPC = { preset: 'icpc' };

describe('the methods core offers', () => {
  it('are its strategies by their presets, and none it does not send', () => {
    expect(methodsOf([MANUAL, PROBLEMS]).map((one) => one.title)).toEqual([
      'Elle puan',
      'Sorular: Sabit puan',
      'Sorular: ICPC',
    ]);
    const later: Strategy = {
      ...PROBLEMS,
      presets: [...PROBLEMS.presets, { key: 'yeni', title: 'Yeni', config: { preset: 'yeni' } }],
    };
    expect(methodsOf([later]).at(-1)?.title).toBe('Sorular: Yeni');
    // One this panel has no table for
    expect(methodsOf([{ ...MANUAL, key: 'oylama', title: 'Oylama' }])).toEqual([]);
    expect(knowsQuestions([MANUAL])).toBe(false);
  });

  it('are found again by a stage’s setting', () => {
    const stage = { id: 's', position: 1, strategy: 'problems', config: ICPC };
    expect(methodOf(methodsOf([MANUAL, PROBLEMS]), stage)?.title).toBe('Sorular: ICPC');
  });

  it('take the settings their preset has in the schema', () => {
    const fixed = settingsOf(PROBLEMS.configSchema, FIXED);
    expect(Object.keys(fixed)).toEqual(['preset', 'tieChain']);
    expect(choicesOf(fixed.tieChain).map((one) => one.const)).toEqual(['last_accepted', 'shared']);
    const icpc = settingsOf(PROBLEMS.configSchema, ICPC);
    expect(Object.keys(icpc)).toContain('penaltyMinutes');
    expect(choicesOf(icpc.tieChain)).toHaveLength(3);
  });

  it('read rules said once per preset too', () => {
    const schema: SettingsSchema = {
      properties: { preset: {}, penaltyMinutes: { type: 'integer' }, attemptPenalty: {} },
      allOf: [
        {
          if: { properties: { preset: { const: 'icpc' } } },
          then: { properties: { penaltyMinutes: { default: 20 }, attemptPenalty: false } },
        },
        {
          if: { properties: { preset: { const: 'fixed' } } },
          then: { properties: { penaltyMinutes: false } },
        },
      ],
    };
    expect(settingsOf(schema, ICPC)).toEqual({
      preset: {},
      penaltyMinutes: { type: 'integer', default: 20 },
    });
  });
});

describe('the settings of core’s rule sets', () => {
  const named = (preset: string) =>
    Object.keys(settingsOf(ALL_RULES.configSchema, { preset })).slice(1);
  it('are the ones each takes', () => {
    expect(named('fixed')).toEqual(['tieChain']);
    expect(named('icpc')).toEqual(['penaltyMinutes', 'compileErrorPenalty', 'tieChain']);
    expect(named('atcoder')).toEqual(named('icpc'));
    expect(named('decay')).toEqual([
      'attemptPenalty',
      'minimumPercent',
      'durationMinutes',
      'compileErrorPenalty',
      'tieChain',
    ]);
    expect(named('ioi')).toEqual([]);
    const decay = settingsOf(ALL_RULES.configSchema, { preset: 'decay' });
    expect(choicesOf(decay.tieChain).map((one) => one.const)).toEqual(['last_accepted', 'shared']);
  });
});

describe('a question’s parts', () => {
  it.each([
    [[10, 30], [10, 30, 60], false],
    [[10, 30, 60], [10, 30, 60], false],
    [[10, 30], [10, 40], true],
    [[10, 30, 60], [20, 40, 40], true],
    [[10, 30, 60], [10, 30], true],
    [[10, 30, 60], [30, 10, 50], true],
    [[10, 30], [10, 20, 30], true],
    [[10, 30], [30, 10], true],
    [[10, 20, 30], [10, 30], true],
    [[100], [10, 30, 60], true],
  ])('%j to %j changes what was written on: %s', (from, to, changes) => {
    expect(changesParts(from, to)).toBe(changes);
  });
});

it('a penalty time in seconds reads as a clock', () => {
  expect([0, 63, 963, 3727].map(clockText)).toEqual(['0:00', '1:03', '16:03', '1:02:07']);
});

describe('what a question is worth', () => {
  const worth = (strategies: Strategy[], preset: string) =>
    worthOf(
      methodOf(methodsOf(strategies), {
        id: 's',
        position: 1,
        strategy: 'problems',
        config: { preset },
      }),
    );
  it('is what core says of the rule', () => {
    expect(
      ['fixed', 'icpc', 'atcoder', 'decay', 'ioi'].map((key) => worth([ALL_RULES], key)),
    ).toEqual(['points', null, 'points', 'points', 'subtasks']);
    expect(worth([], 'ioi')).toBeUndefined();
  });

  it('tells the settings of another rule', () => {
    const [points, parts, none] = [{ points: 5 }, { subtasks: [5] }, {}].map((config) => ({
      config,
    }));
    expect([points, parts, none].map((one) => misfits(one, 'points'))).toEqual([
      false,
      true,
      false,
    ]);
    expect([points, parts, none].map((one) => misfits(one, 'subtasks'))).toEqual([
      true,
      false,
      false,
    ]);
    expect([points, parts, none].map((one) => misfits(one, null))).toEqual([true, true, false]);
    // Nothing goes by a rule that is not known
    expect(misfits(points, undefined)).toBe(false);
  });
});

describe('the verdicts that may come back', () => {
  const row = (id: string, values = {}) => ({
    id,
    entrantId: 'n1',
    points: null,
    itemId: 'q1',
    verdict: 'accepted',
    occurredAt: '2026-12-23T11:00:00Z',
    recordedAt: '2026-12-23T11:00:00Z',
    ...values,
  });
  const revokedAt = '2026-12-23T12:00:00Z';
  it('are the revoked ones that are not back, each submission once', () => {
    expect([...restorable([row('a', { revokedAt }), row('b')])]).toEqual(['a']);
    expect([...restorable([row('a', { revokedAt }), row('c', { restoresId: 'a' })])]).toEqual([]);
    expect([
      ...restorable([row('a', { revokedAt }), row('c', { restoresId: 'a', revokedAt })]),
    ]).toEqual(['c']);
    // A score is another matter
    expect([
      ...restorable([row('p', { points: 5, itemId: undefined, verdict: undefined, revokedAt })]),
    ]).toEqual([]);
  });
});

describe('the scores that may come back', () => {
  const revokedAt = '2026-12-23T12:00:00Z';
  const row = (id: string, values = {}) => ({
    id,
    entrantId: 'n1',
    points: 50,
    recordedAt: '2026-12-23T11:00:00Z',
    ...values,
  });
  const ids = (...rows: ReturnType<typeof row>[]) => [...restorableScores(rows)];
  it('are the revoked ones of an Entrant without a live score, each once', () => {
    expect(ids(row('a', { revokedAt }), row('b', { revokedAt }))).toEqual(['a', 'b']);
    expect(ids(row('a', { revokedAt }), row('b'))).toEqual([]);
    expect(ids(row('a', { revokedAt }), row('b', { entrantId: 'n2' }))).toEqual(['a']);
    // Brought back and revoked again: the same score, not two
    expect(ids(row('a', { revokedAt }), row('b', { restoresId: 'a', revokedAt }))).toEqual(['b']);
    // A verdict is another matter, a live one too
    const verdict = { points: null, itemId: 'q1', verdict: 'accepted', occurredAt: revokedAt };
    expect(ids(row('a', { revokedAt }), row('v', verdict))).toEqual(['a']);
    expect(ids(row('v', { ...verdict, revokedAt }))).toEqual([]);
  });
});

describe('a change of the scoring in the history', () => {
  const lines = (fields: string[], changes: unknown[] = [], itemId?: string) =>
    scoringLines({ fields, changes, itemId }, words);

  it('says a question’s points before and after, one without its own being 1', () => {
    const change = (from: object, to: object) => [{ field: 'items.config', from, to }];
    expect(lines(['items.config'], change({ points: 100 }, { points: 1000 }), 'q4')).toEqual([
      'D sorusu: puan 100 → 1.000',
    ]);
    expect(lines(['items.config'], change({}, { points: 2.5 }), 'q4')).toEqual([
      'D sorusu: puan 1 → 2,5',
    ]);
  });

  it('says a question’s parts before and after', () => {
    const change = (from: object, to: object) => [{ field: 'items.config', from, to }];
    expect(
      lines(['items.config'], change({ subtasks: [10, 30] }, { subtasks: [10, 30, 60] }), 'q4'),
    ).toEqual(['D sorusu: alt görevler 10 + 30 → 10 + 30 + 60']);
    expect(lines(['items.config'], change({ subtasks: [10, 30] }, {}), 'q4')).toEqual([
      'D sorusu: alt görevler 10 + 30 → yok',
    ]);
  });

  it('says what became of a question, one it cannot name too', () => {
    const archived = (to: boolean) => [{ field: 'items.archived', from: !to, to }];
    expect(lines(['items'], [], 'q4')).toEqual(['D sorusu eklendi']);
    expect(lines(['items'], [], 'q9')).toEqual(['Bir soru eklendi']);
    expect(lines(['items.archived'], archived(true), 'q4')).toEqual(['D sorusu kaldırıldı']);
    expect(lines(['items.archived'], archived(false), 'q4')).toEqual(['D sorusu geri getirildi']);
    expect(lines(['items.key', 'items.position'], [], 'q4')).toEqual([
      'D sorusu: kodu değişti',
      'D sorusu: sırası değişti',
    ]);
  });

  it('says the method, once with the settings that came with it', () => {
    expect(
      lines(
        ['strategy', 'config'],
        [
          { field: 'strategy', from: 'manual', to: 'problems' },
          { field: 'config', from: {}, to: ICPC },
        ],
      ),
    ).toEqual(['Puanlama yöntemi: Elle puan → Sorular: ICPC']);
  });

  it('says each setting in core’s own titles', () => {
    const config = (from: object, to: object) => lines(['config'], [{ field: 'config', from, to }]);
    expect(config(FIXED, { ...ICPC, penaltyMinutes: 10 })).toEqual([
      'Puanlama kuralı: Sabit puan → ICPC',
    ]);
    expect(
      config(ICPC, {
        ...ICPC,
        penaltyMinutes: 10,
        compileErrorPenalty: true,
        tieChain: ['last_accepted'],
      }),
    ).toEqual([
      'Reddedilen deneme başına ceza (dakika): 20 → 10',
      'Derleme hatası ret sayılsın: hayır → evet',
      'Eşitlik: Ceza süresi daha az olan önde, sonra Son kabulü daha erken olan önde → Son kabulü daha erken olan önde',
    ]);
    expect(
      scoringLines(
        { fields: ['config'], changes: [{ field: 'config', from: FIXED, to: ICPC }] },
        { strategies: [], questions: [] },
      ),
    ).toEqual(['Puanlama ayarları değişti']);
  });

  it('says the contest’s time, one taken off too', () => {
    expect(
      lines(
        ['startsAt', 'endsAt'],
        [
          { field: 'startsAt', from: null, to: '2026-12-23T14:00:00+03:00' },
          { field: 'endsAt', from: '2026-12-23T17:00:00+03:00', to: null },
        ],
      ),
    ).toEqual(['Başlangıç: yok → 23 Ara 14:00', 'Bitiş: 23 Ara 17:00 → yok']);
  });
});

describe('the time of a Stage', () => {
  it('says the day once where it starts and ends on one', () => {
    const at = (startsAt: string, endsAt: string) => stageTime({ startsAt, endsAt });
    expect(at('2026-10-02T15:00:00Z', '2026-10-02T18:00:00Z')).toMatch(/^2 Eki \d\d:00–\d\d:00$/);
    expect(at('2026-10-02T15:00:00Z', '2026-10-04T18:00:00Z')).toMatch(
      /^2 Eki \d\d:00 – 4 Eki \d\d:00$/,
    );
  });
});
