import {
  addDays,
  itemState,
  notCarriedOut,
  refusedItems,
  reviewDaysProblem,
  reviewProgress,
  showsAccessReviews,
  sortItems,
  sortTargets,
  targetName,
  targetNames,
} from '@/lib/access-reviews';
import type { ReviewItem, ReviewTarget } from '@/lib/api/access-reviews';
import type { Capabilities } from '@/lib/api/capabilities';
import { ProblemError } from '@/lib/api/core';

const counts = { keep: 0, remove: 0, undecided: 0, gone: 0, removed: 0, skipped: 0, failed: 0 };
const item = (over: Partial<ReviewItem>): ReviewItem => ({
  id: 'i',
  scope: 'team_member',
  userId: 'u',
  firstName: 'Ada',
  lastName: 'K',
  email: 'a***@example.com',
  ytuLinked: true,
  since: null,
  decision: null,
  decidedBy: null,
  decidedAt: null,
  canDecide: false,
  self: false,
  gone: false,
  outcome: null,
  ...over,
});

describe('showsAccessReviews', () => {
  const waiting = { id: 'r', closesAt: '2027-06-30T20:59:59Z', pendingItems: 0 };
  it.each<[string, Capabilities, boolean]>([
    ['a Leader with an open review', { accessReview: waiting, can: {} }, true],
    ['a Leader without one', { accessReview: null, features: { accessReviews: true } }, false],
    [
      'DK while the reviews are on',
      { accessReview: null, features: { accessReviews: true }, can: { 'group.read': true } },
      true,
    ],
    [
      'YK while they are off',
      { accessReview: null, features: { accessReviews: false }, can: { 'group.read': true } },
      false,
    ],
    ['YK on an older core', { can: { 'group.read': true } }, false],
  ])('for %s', (_who, data, shown) => {
    expect(showsAccessReviews({ status: 'ready', data })).toBe(shown);
  });

  it('waits for core', () => {
    expect(showsAccessReviews({ status: 'loading' })).toBe(false);
  });
});

it.each([
  ['/UYELER/ARGE/WEBLAB', 'WEBLAB'],
  ['/UYELER/ARGE/WEBLAB/FRONTEND', 'WEBLAB › FRONTEND'],
  ['/ROLLER/forms-yonetici', 'forms-yonetici'],
  ['/ADMIN', 'ADMIN'],
])('names %s %s', (groupPath, name) => {
  expect(targetName({ groupPath })).toBe(name);
});

it('names an app by its name, else its client', () => {
  expect(targetName({ clientId: 'skymail', appName: 'SkyMail' })).toBe('SkyMail');
  expect(targetName({ clientId: 'skymail' })).toBe('skymail');
});

it('counts the answered ones without those that ended by themselves', () => {
  expect(
    reviewProgress({
      keep: 3,
      remove: 2,
      undecided: 4,
      gone: 9,
      removed: 1,
      skipped: 1,
      failed: 1,
    }),
  ).toBe('8/12');
});

it('leaves the answers core has not come to out of those not carried out', () => {
  const closing = { ...counts, remove: 4, skipped: 2, failed: 1 };
  expect(notCarriedOut(closing)).toBe(7);
  expect(notCarriedOut(closing, true)).toBe(3);
});

it('orders the people as Turkish does', () => {
  const named = ['Zeynep', 'Şule', 'Çağla', 'İrem', 'Sude', 'Cem', 'Ilgaz'];
  expect(
    sortItems(named.map((firstName) => item({ firstName, lastName: '' }))).map(
      (row) => row.firstName,
    ),
  ).toEqual(['Cem', 'Çağla', 'Ilgaz', 'İrem', 'Sude', 'Şule', 'Zeynep']);
});

it('names where the access is, then counts the rest', () => {
  const at = (...codes: string[]) =>
    codes.map((code) => item({ groupId: code, groupPath: `/UYELER/ARGE/${code}` }));
  expect(targetNames(at('WEBLAB', 'WEBLAB', 'AIRLAB'))).toBe('WEBLAB, AIRLAB');
  expect(targetNames(at('A', 'B', 'C', 'D', 'E'))).toBe('A, B, C ve 2 yer daha');
});

it('puts what waits for the reader first', () => {
  const target = (clientId: string, pending: number): ReviewTarget => ({
    ...counts,
    scope: 'app_assignment',
    clientId,
    pending,
  });
  expect(
    sortTargets([target('a', 0), target('b', 2), target('c', 0), target('d', 5)]).map(
      (row) => row.clientId,
    ),
  ).toEqual(['b', 'd', 'a', 'c']);
});

describe('itemState', () => {
  it('never says what was answered about the reader', () => {
    expect(itemState(item({ self: true }))).toEqual({
      text: 'Kendi üyeliğin',
      note: 'Karar sonra belli olur',
    });
    expect(itemState(item({ self: true }), true).note).toBeUndefined();
  });

  it.each([
    [{ gone: true }, 'Üyelik bitmiş'],
    [{ gone: true, scope: 'app_assignment' as const }, 'Rol kalkmış'],
    [{ gone: true, decision: 'remove' as const, outcome: 'removed' as const }, 'Çıkarıldı'],
    [{}, 'Yanıtsız'],
  ])('reads %j', (over, text) => {
    expect(itemState(item(over)).text).toBe(text);
  });

  it('says who answered and when, also once their account is gone', () => {
    const answered = { decision: 'keep' as const, decidedAt: '2027-06-01T09:00:00Z' };
    expect(itemState(item({ ...answered, decidedBy: { id: 'b', name: 'Bora K' } }))).toEqual({
      text: 'Kalsın',
      note: 'Bora K, 01.06.2027',
    });
    expect(itemState(item(answered)).note).toBe('Silinmiş hesap, 01.06.2027');
  });
});

describe('reviewDaysProblem', () => {
  const today = '2027-02-01';
  it.each([
    [today, '2027-02-03', null],
    [today, '2027-02-02', 'Dönem 3–60 gün sürer.'],
    [today, addDays(today, 59), null],
    [today, addDays(today, 60), 'Dönem 3–60 gün sürer.'],
    [addDays(today, 30), addDays(today, 40), null],
    [addDays(today, 31), addDays(today, 40), 'Başlangıç bugünden en çok 30 gün sonra olabilir.'],
    [addDays(today, -1), addDays(today, 9), 'Başlangıç bugünden en çok 30 gün sonra olabilir.'],
    [today, '', 'Başlangıç ve son günü seç.'],
  ])('%s to %s: %s', (opensAt, closesAt, problem) => {
    expect(reviewDaysProblem(opensAt, closesAt, today)).toBe(problem);
  });
});

it('reads the refused items of a decision request', () => {
  const items = [{ itemId: 'a', code: 'self_review' }, { code: 'forbidden' }];
  expect(refusedItems(new ProblemError(403, 'x', { fields: { items } }))).toEqual(['a']);
  expect(refusedItems(new ProblemError(403, 'x'))).toEqual([]);
  expect(refusedItems(new Error('x'))).toEqual([]);
});
