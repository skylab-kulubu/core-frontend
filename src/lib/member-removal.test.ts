import { ProblemError } from '@/lib/api/core';
import {
  isOut,
  refusalSummary,
  removalProblem,
  removalQuestion,
  removeEach,
} from '@/lib/member-removal';

const person = (id: string, firstName: string, sourceGroupPath?: string) => ({
  id,
  firstName,
  lastName: 'K',
  email: `${id}@example.com`,
  sourceGroupPath,
});
const TEAM = { name: 'WEBLAB', path: '/UYELER/ARGE/WEBLAB' };

describe('removeEach', () => {
  it('keeps at most the limit in flight and goes on past a refusal', async () => {
    let inFlight = 0;
    let most = 0;
    const refusal = new ProblemError(403, 'Forbidden');
    const { removed, refused } = await removeEach(
      Array.from({ length: 10 }, (_, at) => `u${at}`),
      4,
      async (id) => {
        inFlight += 1;
        most = Math.max(most, inFlight);
        await new Promise((resolve) => setTimeout(resolve, 1));
        inFlight -= 1;
        if (id === 'u3') throw refusal;
      },
    );
    expect(most).toBe(4);
    expect(removed).toHaveLength(9);
    expect([...refused]).toEqual([['u3', refusal]]);
  });

  it.each([
    ['the connection drops', new TypeError('Failed to fetch')],
    ['the session ends', new ProblemError(401, 'Unauthorized')],
    ['the write budget is spent', new ProblemError(429, 'Too Many Requests')],
  ])('asks for nobody else once %s', async (_what, error) => {
    const remove = jest.fn((id: string) =>
      id === 'b' ? Promise.reject(error) : Promise.resolve(),
    );
    const { removed, refused } = await removeEach(['a', 'b', 'c', 'd'], 1, remove);
    expect(remove.mock.calls.map(([id]) => id)).toEqual(['a', 'b']);
    expect(removed).toEqual(['a']);
    expect([...refused.keys()]).toEqual(['b', 'c', 'd']);
    expect(refused.get('d')).toBe(error);
  });
});

describe('isOut', () => {
  it('goes by the list: gone, or listed from another Group than the one asked about', () => {
    const lead = person('ada', 'Ada', `${TEAM.path}/LIDERLER`);
    expect(isOut(lead, [])).toBe(true);
    expect(isOut(lead, [person('ada', 'Ada', TEAM.path)])).toBe(true);
    expect(isOut(lead, [{ ...lead }])).toBe(false);
  });
});

describe('removalQuestion', () => {
  it('names the first three and counts the rest', () => {
    const people = ['Ada', 'Bora', 'Cem', 'Defne', 'Ece'].map((name) => person(name, name));
    const { title, description } = removalQuestion(people, TEAM, [], 'someone');
    expect(title).toBe('5 kişi WEBLAB grubundan çıkarılsın mı?');
    expect(description).toMatch(/^Ada K, Bora K, Cem K ve 2 kişi daha\. Bu grubun rollerini/);
  });

  it('says when the reader is among them', () => {
    const people = [person('me', 'Ada'), person('x', 'Bora')];
    expect(removalQuestion(people, TEAM, [], 'me').description).toContain(
      'Aralarında sen de varsın.',
    );
    expect(removalQuestion([people[0]!], TEAM, [], 'me').description).toContain(
      'Kendini çıkarıyorsun.',
    );
    expect(removalQuestion(people, TEAM, [], undefined).description).not.toContain('sen de');
  });

  it('says when the Team would have no Leader left, and only then', () => {
    const ada = person('ada', 'Ada', `${TEAM.path}/LIDERLER`);
    const cem = person('cem', 'Cem', `${TEAM.path}/KOORDINATORLER`);
    const leaders = [
      { ...ada, kind: 'LIDERLER', groupId: 'l' },
      { ...cem, kind: 'KOORDINATORLER', groupId: 'k' },
    ];
    const text = 'Ekibin lideri kalmaz.';
    expect(removalQuestion([ada, cem], TEAM, leaders, 'x').description).toContain(text);
    expect(removalQuestion([ada], TEAM, leaders, 'x').description).not.toContain(text);
    // Listed as sitting in the Team itself: that membership goes, the Leader group's stays
    const direct = person('ada', 'Ada', TEAM.path);
    expect(removalQuestion([direct, cem], TEAM, leaders, 'x').description).not.toContain(text);
    expect(removalQuestion([ada], TEAM, [], 'x').description).not.toContain(text);
  });
});

describe('the reasons', () => {
  it('gathers the refused ones under one reason', () => {
    const people = ['Ada', 'Bora', 'Cem'].map((name) => person(name, name));
    const reasons = new Map([
      ['Ada', 'Bir.'],
      ['Bora', 'İki.'],
      ['Cem', 'Bir.'],
    ]);
    expect(refusalSummary(people, reasons)).toBe('Ada K, Cem K: Bir. Bora K: İki.');
  });

  it('words core’s refusals of a Protected Team and of the reader’s own Leaders', () => {
    const refusal = (code: string) => new ProblemError(403, 'Forbidden', { code });
    expect(removalProblem(refusal('protected_group'))).toBe('Korunan ekip: yalnız YK değiştirir.');
    expect(removalProblem(refusal('leader_group_needs_parent'))).toContain('üst ekibin liderleri');
    expect(removalProblem(new ProblemError(403, 'Forbidden'))).toBe('Bu işlem için yetkin yok.');
  });
});
