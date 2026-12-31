import type { TaskHint } from '@/lib/api/competition-flags';
import {
  hintDraft,
  readHints,
  readTask,
  rebasedHints,
  taskDraft,
  taskValueText,
} from './competition-tasks';

const STATIC = { preset: 'ctfd-static' };
const DYNAMIC = { preset: 'ctfd-dynamic' };

describe('the value of a task', () => {
  it('is the method’s own until another is typed', () => {
    expect(readTask(taskDraft({}, STATIC), STATIC)).toEqual({ config: {} });
    expect(readTask(taskDraft({}, DYNAMIC), DYNAMIC)).toEqual({ config: {} });
    // One of the other kind is written, whatever the method
    expect(readTask(taskDraft({}, STATIC), DYNAMIC)).toEqual({
      config: { value: { type: 'static', points: 100 } },
    });
  });

  it('comes back from its form as it was', () => {
    const config = {
      value: {
        type: 'dynamic',
        initial: 1000,
        minimum: 100,
        decay: 15,
        function: 'logarithmic',
      },
      maxAttempts: 10,
    } as const;
    expect(readTask(taskDraft(config, STATIC), STATIC)).toEqual({ config });
    expect(taskValueText(config.value)).toBe(
      '1.000 → en az 100, ilk çözümden sonraki 15 çözümde en aza iner, önce yavaş',
    );
  });

  it.each([
    ['0', '', 'Puan: 1 ile 1.000.000 arasında bir tam sayı yaz.'],
    ['2,5', '', 'Puan: 1 ile 1.000.000 arasında bir tam sayı yaz.'],
    ['1.000.001', '', 'Puan: 1 ile 1.000.000 arasında bir tam sayı yaz.'],
    ['100', '1001', 'Yanlış deneme hakkı: en çok 1.000; boşsa sınırsız.'],
  ])('is refused as %s with %s tries', (points, maxAttempts, problem) => {
    expect(readTask({ ...taskDraft({}, STATIC), points, maxAttempts }, STATIC)).toEqual({
      problem,
    });
  });
});

describe('the hints', () => {
  const hint = (id: string, values: Partial<TaskHint> = {}): TaskHint => ({
    id,
    cost: 10,
    text: id,
    openedBy: 0,
    ...values,
  });

  it('typed go on over those read again', () => {
    const base = [hint('a'), hint('b'), hint('c')];
    const typed = [
      { ...hintDraft(base[1]), text: 'yeni' },
      { ...hintDraft(base[0]), text: 'x' },
    ];
    const now = [hint('a', { openedBy: 1 }), hint('b'), hint('c', { openedBy: 2 }), hint('d')];
    expect(rebasedHints(typed, base, now).map(({ id, text }) => [id, text])).toEqual([
      // Still the one typed here
      ['b', 'yeni'],
      // Opened: as it was saved, one taken out here too
      ['a', 'a'],
      ['c', 'c'],
      // Somebody else's
      ['d', 'd'],
    ]);
    expect(rebasedHints(typed, base, [hint('a')]).map(({ id }) => id)).toEqual(['a']);
  });

  it('cost whole points, nothing when left empty', () => {
    expect(readHints([{ row: '1', cost: '', text: ' Bak ' }], 100)).toEqual({
      hints: [{ cost: 0, text: 'Bak' }],
    });
    expect(readHints([{ row: '1', cost: '101', text: 'Bak' }], 100)).toEqual({
      problem: '1. ipucunun bedeli: 0 ile 100 arasında bir tam sayı yaz.',
    });
  });
});
