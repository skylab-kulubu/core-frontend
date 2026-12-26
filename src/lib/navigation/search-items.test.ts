import { groupSearchItems } from './search-items';

describe('groupSearchItems', () => {
  const groups = [
    { id: 'g-all', name: 'UYELER', path: '/UYELER' },
    { id: 'g-yk', name: 'YK', path: '/YK' },
  ];

  it.each(['uyeler', 'kayıtlı'])('finds the root Group by its code and its words (%s)', (query) => {
    expect(groupSearchItems(groups, query)).toEqual([
      expect.objectContaining({ label: 'Kayıtlı kişiler', href: '/groups/g-all' }),
    ]);
  });
});
