import { MenuItem } from '@skylab-kulubu/skylcn-ui';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import type { UserCard } from '@/lib/api/identity';
import { UserCardView } from './UserCardView';

const card: UserCard = {
  id: 'u1',
  email: 'ada@example.com',
  firstName: 'Ada',
  lastName: 'Lovelace',
  skyNumber: 'SKY-1',
  department: 'Bilgisayar',
  phone: '555',
  groups: [{ id: 'g-web', name: 'WEBLAB', path: '/UYELER/ARGE/WEBLAB' }],
  inheritedRoles: [{ clientId: 'skynotify', role: 'send' }],
  extraRoles: [{ clientId: 'core', role: 'events:write' }],
};

describe('UserCardView', () => {
  it('opens on Genel: the direct role as a note, the profile and the groups by name', async () => {
    const onLogout = jest.fn();
    render(<UserCardView card={card} canEditProfile canReadFull onLogout={onLogout} />);
    expect(screen.getByRole('heading', { name: 'Ada Lovelace' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Genel' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Gruplar ve yetkiler' })).toHaveAttribute(
      'href',
      '/users/u1?tab=gruplar',
    );
    // Without the account there is no account tab
    expect(screen.queryByRole('link', { name: 'Hesap ve güvenlik' })).toBeNull();
    expect(screen.getByText('555')).toBeInTheDocument();
    expect(screen.getByText('Kişiye doğrudan verilmiş rol')).toBeInTheDocument();
    expect(screen.getByText('core: events:write')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /WEBLAB/ })).toHaveAttribute('href', '/groups/g-web');
    // Roles and their Kaldır are on Gruplar ve yetkiler
    expect(screen.queryByRole('button', { name: 'Kaldır' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Oturumları kapat' }));
    expect(onLogout).toHaveBeenCalled();
  });

  it('keeps groups, roles, the direct role and their actions on Gruplar ve yetkiler', async () => {
    const onAddGroup = jest.fn();
    const onRemoveRole = jest.fn();
    render(
      <UserCardView
        card={card}
        tab="gruplar"
        onAddGroup={onAddGroup}
        onRemoveRole={onRemoveRole}
      />,
    );
    expect(screen.getByRole('link', { name: 'Gruplar ve yetkiler' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(screen.getByRole('link', { name: /UYELER.*WEBLAB/ })).toHaveAttribute(
      'href',
      '/groups/g-web',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Grup ekle' }));
    expect(onAddGroup).toHaveBeenCalled();
    expect(screen.getByText('send')).toBeInTheDocument();
    // Yetkiler counts the roles that come from the groups
    expect(screen.getByRole('heading', { name: 'Yetkiler 1' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Kaldır' }));
    expect(onRemoveRole).toHaveBeenCalledWith({ clientId: 'core', role: 'events:write' });
  });

  it('edits the profile in place', async () => {
    const onSaveProfile = jest.fn();
    render(<UserCardView card={card} canEditProfile onSaveProfile={onSaveProfile} />);
    await userEvent.click(screen.getByRole('button', { name: 'Düzenle' }));
    await userEvent.clear(screen.getByLabelText('Bölüm'));
    await userEvent.type(screen.getByLabelText('Bölüm'), 'Elektrik');
    await userEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    expect(onSaveProfile).toHaveBeenCalledWith(expect.objectContaining({ department: 'Elektrik' }));
  });

  it('ends a fact with its dot, so a wrapped line never starts with one', () => {
    render(<UserCardView card={card} />);
    const line = screen.getByText(
      (_, el) => el?.tagName === 'P' && Boolean(el.textContent?.startsWith('ada@example.com')),
    );
    expect(line.firstElementChild?.textContent).toBe('ada@example.com·');
    expect(line.lastElementChild?.textContent).toBe('SKY-1');
  });

  it('says a refused command under the command bar', () => {
    render(<UserCardView card={card} onLogout={jest.fn()} commandError="Kilit açılamadı" />);
    expect(screen.getByRole('alert')).toHaveTextContent('Kilit açılamadı');
  });

  it('opens Genel for Düzenle pressed on another tab', async () => {
    const onOpenTab = jest.fn();
    render(<UserCardView card={card} tab="gruplar" canEditProfile onOpenTab={onOpenTab} />);
    await userEvent.click(screen.getByRole('button', { name: 'Düzenle' }));
    expect(onOpenTab).toHaveBeenCalledWith('genel');
  });
});

it('shows the account tabs, the notes and the menu it is given', async () => {
  const { rerender } = render(
    <UserCardView
      card={card}
      menuItems={[<MenuItem key="p">Geçici parola</MenuItem>]}
      notices={<p>Hesap geçici kilitli</p>}
      account={<section aria-label="Hesap">Hesap</section>}
      history={<section aria-label="Girişler">Girişler</section>}
    />,
  );
  expect(screen.getByText('Hesap geçici kilitli')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Hesap ve güvenlik' })).toHaveAttribute(
    'href',
    '/users/u1?tab=hesap',
  );
  expect(screen.queryByRole('region', { name: 'Hesap' })).toBeNull();
  await userEvent.click(screen.getByRole('button', { name: 'Diğer eylemler' }));
  expect(await screen.findByRole('menuitem', { name: 'Geçici parola' })).toBeInTheDocument();
  rerender(
    <UserCardView
      card={card}
      tab="girisler"
      account={<section aria-label="Hesap">Hesap</section>}
      history={<section aria-label="Girişler">Girişler</section>}
    />,
  );
  expect(screen.getByRole('region', { name: 'Girişler' })).toBeInTheDocument();
  expect(screen.queryByText('Hesap geçici kilitli')).toBeNull();
});
