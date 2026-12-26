import { criterionKey, readCriterion } from './competition-criteria';

const TYPED = { name: 'Tasarım', weight: '1', low: '1', high: '10' };

describe('a criterion as it is typed', () => {
  it('leaves out what core has by itself', () => {
    expect(readCriterion(TYPED)).toEqual({ config: {} });
    expect(readCriterion({ ...TYPED, weight: '2,5', low: '0', high: '100' })).toEqual({
      config: { weight: 2.5, scale: [0, 100] },
    });
  });

  it.each([
    [{ weight: '0' }, /Ağırlık/],
    [{ weight: '1001' }, /Ağırlık/],
    [{ weight: '' }, /Ağırlık/],
    [{ low: '10' }, /Puan aralığını/],
    [{ low: '-1' }, /Puan aralığını/],
    [{ high: '1001' }, /Puan aralığını/],
  ])('says what is wrong with %j', (typed, said) => {
    expect(readCriterion({ ...TYPED, ...typed })).toEqual({
      problem: expect.stringMatching(said),
    });
  });

  it('gets its key from its name, one that no other has', () => {
    expect(criterionKey('Çığır Açan İş!', [])).toBe('cigir-acan-is');
    expect(criterionKey('Kod', [{ key: 'KOD' }, { key: 'kod-2' }])).toBe('kod-3');
    expect(criterionKey('🎮', [])).toBe('kriter');
    expect(criterionKey('a'.repeat(80), []).length).toBeLessThanOrEqual(28);
  });
});
