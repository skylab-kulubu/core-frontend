import { personTabFrom, personTabHref } from './person-tabs';

describe('person card tabs', () => {
  it('keeps Genel at the card address and puts the others in ?tab=', () => {
    expect(personTabHref('u1', 'genel')).toBe('/users/u1');
    expect(personTabHref('u1', 'gruplar')).toBe('/users/u1?tab=gruplar');
    expect(personTabHref('u1', 'girisler')).toBe('/users/u1?tab=girisler');
  });

  it('opens Genel for no tab, an unknown one, or one the reader does not have', () => {
    const all = ['genel', 'gruplar', 'hesap', 'girisler'] as const;
    expect(personTabFrom(null, all)).toBe('genel');
    expect(personTabFrom('yetkiler', all)).toBe('genel');
    expect(personTabFrom('hesap', all)).toBe('hesap');
    expect(personTabFrom('hesap', ['genel', 'gruplar'])).toBe('genel');
  });
});
