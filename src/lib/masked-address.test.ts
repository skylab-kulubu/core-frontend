import { maskAddress, matchesMasked } from '@/lib/masked-address';

it('masks as core does', () => {
  expect(maskAddress(' ada@example.com ')).toBe('a***@example.com');
  expect(maskAddress('ada')).toBe('ada');
  expect(maskAddress('@example.com')).toBe('@example.com');
});

it.each([
  ['ada@example.com', true],
  ['Ada@EXAMPLE.com', true],
  ['ada@exam', true],
  ['a***@example.com', true],
  ['bora@example.com', false],
  ['ada@example.org', false],
  ['yılmaz', true],
])('finds a***@example.com of Yılmaz for %s: %s', (query, found) => {
  expect(matchesMasked(query, 'a***@example.com', 'Ada Yılmaz')).toBe(found);
});

it('reads İ as core does', () => {
  expect(matchesMasked('İrem@example.com', 'i***@example.com', 'İrem K')).toBe(true);
  expect(matchesMasked('İREM', 'i***@example.com', 'İrem K')).toBe(true);
  expect(matchesMasked('irem', 'i***@example.com', 'İrem K')).toBe(true);
});

it('does not fall over a row without an address', () => {
  expect(matchesMasked('ada@example.com', undefined, 'Ada')).toBe(false);
});
