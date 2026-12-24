import { personStorage } from '@/lib/person-storage';

const PREFIX = 'panel.work:';

describe('personStorage', () => {
  beforeEach(() => window.sessionStorage.clear());

  it('keeps each person’s work from the next one in the same tab', () => {
    const first = personStorage(PREFIX, 'u1')!;
    const second = personStorage(PREFIX, 'u2')!;
    first.setItem(`${PREFIX}new`, 'typed');
    expect(first.getItem(`${PREFIX}new`)).toBe('typed');
    expect(first.keys()).toEqual([`${PREFIX}new`]);
    expect(second.getItem(`${PREFIX}new`)).toBeNull();
    expect(second.keys()).toEqual([]);
    second.removeItem(`${PREFIX}new`);
    expect(first.getItem(`${PREFIX}new`)).toBe('typed');
  });

  it('removes what was kept without a person, and nothing else', () => {
    window.sessionStorage.setItem(`${PREFIX}new`, 'whose?');
    window.sessionStorage.setItem('other', '1');
    expect(personStorage(PREFIX, 'u1')!.getItem(`${PREFIX}new`)).toBeNull();
    expect(Object.keys(window.sessionStorage)).toEqual(['other']);
  });

  it('is nothing without a person', () => {
    expect(personStorage(PREFIX, undefined)).toBeNull();
  });
});
