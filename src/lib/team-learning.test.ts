import { ProblemError } from '@/lib/api/core';
import {
  courseBody,
  courseForm,
  dayText,
  inOrder,
  keepArchived,
  learningIsOff,
  learningProblemMessage,
  matrixScopes,
  moduleBody,
  moduleChip,
  moduleForm,
  movedModule,
  withDone,
} from '@/lib/team-learning';
import { course, courseModule } from '@/test/team-learning';
import { summaryFor } from '@/test/team-tasks';

const NOW = new Date('2026-12-07T21:30:00Z');

describe('where the reader stands with a module', () => {
  it('says the day it was completed, by any way', () => {
    const mine = { completedAt: '2026-12-02T22:00:00Z', source: 'task' as const };
    expect(moduleChip(courseModule({ mine }), true, NOW)?.label).toBe('Tamamlandı · 3 Aralık');
    expect(moduleChip(courseModule({ mine }), false, NOW)?.kind).toBe('active');
  });

  it('waits from its day on, Istanbul’s', () => {
    const chip = (startsOn: string | null) => moduleChip(courseModule({ startsOn }), true, NOW);
    expect(chip(null)?.label).toBe('Bekliyor');
    // 00:30 on the 8th in Istanbul
    expect(chip('2026-12-08')?.label).toBe('Bekliyor');
    expect(chip('2026-12-09')?.label).toBe('Yakında');
    expect(moduleChip(courseModule(), false, NOW)).toBeNull();
  });

  it('reads a day without moving it to another', () => {
    expect(dayText('2026-12-07')).toBe('7 Aralık 2026');
  });
});

describe('a course changed here', () => {
  it('counts the completions of the modules in use', () => {
    const mine = { completedAt: '2026-12-02T10:00:00Z', source: 'manual' as const };
    const old = courseModule({ id: 'eski', position: 4, archivedAt: '2026-12-01T10:00:00Z', mine });
    const shown = course({ modules: [...course().modules, old] });
    expect(withDone(shown, 'm2', mine).completed).toBe(2);
    expect(withDone(shown, 'm1', null).completed).toBe(0);
  });

  it('keeps the archived modules core’s answer leaves out', () => {
    const old = courseModule({ id: 'eski', archivedAt: '2026-12-01T10:00:00Z' });
    const shown = course({ modules: [...course().modules, old] });
    expect(keepArchived(shown, course()).modules.map((row) => row.id)).toEqual([
      'm1',
      'm2',
      'm3',
      'eski',
    ]);
    // Out of the archive in the answer: not there twice
    const back = course({ modules: [courseModule({ id: 'eski' })] });
    expect(keepArchived(shown, back).modules).toHaveLength(1);
  });

  it.each([
    [['a', 'b', 'c'], ['b', 'c', 'a'], { id: 'a', position: 3 }],
    [['a', 'b', 'c'], ['c', 'a', 'b'], { id: 'c', position: 1 }],
    [['a', 'b', 'c'], ['a', 'c', 'b'], { id: 'b', position: 3 }],
    [['a', 'b', 'c', 'd'], ['a', 'd', 'b', 'c'], { id: 'd', position: 2 }],
    [['a', 'b'], ['a', 'b'], null],
  ])('finds the module moved from %j to %j', (before, after, moved) => {
    expect(movedModule(before, after)).toEqual(moved);
  });

  it('draws an order before core has written it', () => {
    const shown = inOrder(course(), ['m3', 'm1', 'm2']);
    expect(shown.modules.map((row) => [row.id, row.position])).toEqual([
      ['m3', 1],
      ['m1', 2],
      ['m2', 3],
    ]);
  });
});

describe('whose rows of the matrix one reads', () => {
  const ids = (scopes: ReturnType<typeof matrixScopes>) => ({
    whole: scopes.whole,
    subs: scopes.subs.map((sub) => sub.id),
  });
  it('is the course’s scope for its managers and the Privileged readers', () => {
    const managed = course({ can: { manage: true } });
    expect(ids(matrixScopes(managed, summaryFor('leader'), false))).toEqual({
      whole: true,
      subs: ['cv', 'rl'],
    });
    expect(ids(matrixScopes(course({ scope: ['cv'] }), summaryFor('reader'), false))).toEqual({
      whole: true,
      subs: ['cv'],
    });
  });
  it('is their own Sub-team, where the course reaches it, for its Leader', () => {
    const summary = summaryFor('subteam_leader');
    expect(ids(matrixScopes(course(), summary, false))).toEqual({ whole: false, subs: ['cv'] });
    expect(ids(matrixScopes(course({ scope: ['rl'] }), summary, false)).subs).toEqual([]);
  });
  it('reaches the Groups under a Sub-team the course is for, and the one over it', () => {
    const summary = summaryFor('leader');
    const [cv, rl] = summary.subTeams;
    const under = { ...cv, id: 'cv-3d', path: `${cv.path}/3D` };
    // Alike by name only
    const beside = { ...cv, id: 'cv2', path: `${cv.path}2` };
    const deep = { ...summary, subTeams: [cv, under, beside, rl] };
    const subs = (scope: string[]) => ids(matrixScopes(course({ scope }), deep, false)).subs;
    expect(subs(['cv'])).toEqual(['cv', 'cv-3d']);
    expect(subs(['cv-3d'])).toEqual(['cv', 'cv-3d']);
    expect(subs(['silinmis'])).toEqual([]);
  });
  it('is the whole for a member who reads the whole club', () => {
    expect(ids(matrixScopes(course(), summaryFor('member'), true))).toEqual({
      whole: true,
      subs: ['cv', 'rl'],
    });
  });
  it('is nobody’s for a member', () => {
    expect(ids(matrixScopes(course(), summaryFor('member'), false))).toEqual({
      whole: false,
      subs: [],
    });
  });
});

describe('what a form sends', () => {
  it('is everything of a new record, and only what changed of a stored one', () => {
    const start = courseForm(course({ scope: ['cv'] }), []);
    expect(courseBody({ title: ' Yeni ', summary: '', scope: [] }, null)).toEqual({
      body: { title: 'Yeni', summary: '', scope: [] },
    });
    expect(courseBody({ ...start, summary: 'On hafta' }, start)).toEqual({
      body: { summary: 'On hafta' },
    });
    expect(courseBody(start, start)).toEqual({ body: {} });
    expect(courseBody({ ...start, title: '  ' }, start)).toEqual({ error: 'Başlık yaz.' });
  });

  it('clears a module’s day with null', () => {
    const start = moduleForm(courseModule({ startsOn: '2026-12-07' }));
    expect(moduleBody({ ...start, startsOn: '' }, start)).toEqual({ body: { startsOn: null } });
    expect(moduleBody(moduleForm(null), null)).toEqual({ error: 'Başlık yaz.' });
    expect(moduleBody({ ...moduleForm(null), title: 'CNN' }, null)).toEqual({
      body: { title: 'CNN', summary: '', startsOn: null, completion: 'manual' },
    });
  });
});

it('says what core refused', () => {
  const said = (code: string, fields = {}) =>
    learningProblemMessage(new ProblemError(409, 'x', { code, fields }), 'Olmadı');
  expect(said('module_by_task')).toBe('Bu modül görevi kabul edilince tamamlanır.');
  expect(said('too_many_modules', { max: 100 })).toBe('Kursta en çok 100 modül olur.');
  expect(said('module_invalid')).toBe('Seçilen modül artık yok ya da arşivde.');
  expect(learningIsOff(new ProblemError(404, 'Not Found'))).toBe(true);
  expect(learningIsOff(new ProblemError(503, 'x'))).toBe(false);
});
