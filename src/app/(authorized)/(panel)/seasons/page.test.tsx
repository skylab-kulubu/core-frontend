import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import SeasonsPage from '@/app/(authorized)/(panel)/seasons/page';
import { ProblemError } from '@/lib/api/core';
import { seasonsApi } from '@/lib/api/seasons';

// The address is the list's state: the hook writes history, and this reads it back
const mockListeners = new Set<() => void>();
function mockSubscribe(listener: () => void) {
  mockListeners.add(listener);
  return () => mockListeners.delete(listener);
}
for (const method of ['pushState', 'replaceState'] as const) {
  const original = window.history[method].bind(window.history);
  window.history[method] = (...args: Parameters<History['pushState']>) => {
    original(...args);
    mockListeners.forEach((listener) => listener());
  };
}

const mockPush = jest.fn();
jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: mockPush, replace: jest.fn() }),
  usePathname: () => '/seasons',
  useSearchParams: () => {
    const { useSyncExternalStore } = jest.requireActual('react') as typeof import('react');
    const text = useSyncExternalStore(
      mockSubscribe,
      () => window.location.search,
      () => '',
    );
    return new URLSearchParams(text);
  },
}));

let mockGroups = ['/UYELER/YK'];
jest.mock('@/context/AuthContext', () => ({
  useAuth: () => ({
    user: {
      id: 'yk',
      username: 'yk',
      email: 'yk@example.com',
      firstName: 'Y',
      lastName: 'K',
      roles: [],
      groups: mockGroups,
    },
  }),
}));

jest.mock('@/lib/api/seasons', () => ({
  seasonsApi: { list: jest.fn(), create: jest.fn(), update: jest.fn(), listEvents: jest.fn() },
}));

const current = {
  id: 's1',
  name: '2026-2027',
  active: true,
  startDate: '2026-09-28T00:00:00+03:00',
  endDate: '2027-05-31T23:59:00+03:00',
};
// jsdom has no PointerEvent; base-ui's Switch sends one on a click
beforeAll(() => {
  if (!('PointerEvent' in window)) {
    Object.defineProperty(window, 'PointerEvent', { value: MouseEvent, configurable: true });
  }
});

const last = { id: 's0', name: '2025-2026', active: false };

describe('Yıllar', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    window.history.replaceState(null, '', '/seasons');
    mockGroups = ['/UYELER/YK'];
    (seasonsApi.list as jest.Mock).mockResolvedValue([current, last]);
    (seasonsApi.listEvents as jest.Mock).mockImplementation((id: string) =>
      Promise.resolve(id === 's1' ? [{ id: 'e1' }, { id: 'e2' }, { id: 'e3' }] : []),
    );
  });

  it('lists the seasons, each a way into its own page, with its events', async () => {
    render(<SeasonsPage />);
    const row = await screen.findByRole('link', { name: '2026-2027' });
    expect(row).toHaveAttribute('href', '/seasons/s1');
    expect(screen.getByRole('link', { name: '2025-2026' })).toHaveAttribute('href', '/seasons/s0');
    expect(screen.getByText('28 Eyl 2026 – 31 May 2027')).toBeInTheDocument();
    // The events of each season, read after the list
    expect(await screen.findByText('3')).toBeInTheDocument();
    expect(screen.getAllByText('Aktif').length).toBeGreaterThan(0);
  });

  it('narrows to the passive seasons with the view chip', async () => {
    const user = userEvent.setup();
    render(<SeasonsPage />);
    await screen.findByRole('link', { name: '2026-2027' });
    await user.click(screen.getByRole('button', { name: /^Pasif/ }));
    await waitFor(() =>
      expect(screen.queryByRole('link', { name: '2026-2027' })).not.toBeInTheDocument(),
    );
    expect(screen.getByRole('link', { name: '2025-2026' })).toBeInTheDocument();
  });

  it('adds a season and opens its page', async () => {
    const user = userEvent.setup();
    (seasonsApi.create as jest.Mock).mockResolvedValue({ ...current, id: 's2', name: 'Yeni' });
    render(<SeasonsPage />);
    await user.click(await screen.findByRole('button', { name: 'Yıl ekle' }));
    const dialog = await screen.findByRole('dialog', { name: 'Yıl ekle' });
    expect(within(dialog).getByLabelText('Bitiş')).toHaveAccessibleDescription(
      'Yönetim görevleri bu gün biter.',
    );
    await user.type(within(dialog).getByLabelText('Ad'), 'Yeni');
    await user.click(within(dialog).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() =>
      expect(seasonsApi.create).toHaveBeenCalledWith(
        expect.objectContaining({ name: 'Yeni', active: false }),
      ),
    );
    expect(await screen.findByText('Yıl eklendi')).toBeInTheDocument();
    expect(mockPush).toHaveBeenCalledWith('/seasons/s2');
  });

  describe('a new season that is active, while another one is', () => {
    const created = { ...current, id: 's2', name: '2027-2028' };

    async function addActive() {
      const user = userEvent.setup();
      (seasonsApi.create as jest.Mock).mockResolvedValue(created);
      render(<SeasonsPage />);
      await user.click(await screen.findByRole('button', { name: 'Yıl ekle' }));
      const drawer = await screen.findByRole('dialog', { name: 'Yıl ekle' });
      await user.type(within(drawer).getByLabelText('Ad'), '2027-2028');
      await user.click(within(drawer).getByRole('switch', { name: 'Aktif' }));
      // core lists the active ones alone, read when Kaydet is pressed
      (seasonsApi.list as jest.Mock).mockResolvedValue([current]);
      await user.click(within(drawer).getByRole('button', { name: 'Kaydet' }));
      const ask = await screen.findByRole('alertdialog', { name: '"2026-2027" pasif olsun mu?' });
      expect(seasonsApi.list).toHaveBeenLastCalledWith(true);
      expect(seasonsApi.create).not.toHaveBeenCalled();
      return { user, ask, yes: () => within(ask).getByRole('button', { name: /Pasif yap/ }) };
    }

    it('makes the other passive with one yes', async () => {
      (seasonsApi.update as jest.Mock).mockResolvedValue({ ...current, active: false });
      const { user, yes } = await addActive();
      await user.click(yes());
      await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/seasons/s2'));
      expect(seasonsApi.create).toHaveBeenCalledWith(
        expect.objectContaining({ name: '2027-2028', active: true }),
      );
      expect(seasonsApi.update).toHaveBeenCalledWith('s1', { active: false });
    });

    it('changes neither on Vazgeç', async () => {
      const { user, ask } = await addActive();
      await user.click(within(ask).getByRole('button', { name: 'Vazgeç' }));
      await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
      expect(seasonsApi.create).not.toHaveBeenCalled();
      expect(seasonsApi.update).not.toHaveBeenCalled();
      expect(screen.getByLabelText('Ad')).toHaveValue('2027-2028');
    });

    it('says the other one stayed active, and tries only that again', async () => {
      (seasonsApi.update as jest.Mock)
        .mockRejectedValueOnce(new ProblemError(500, 'Internal Server Error'))
        .mockResolvedValueOnce({ ...current, active: false });
      const { user, ask, yes } = await addActive();
      await user.click(yes());
      expect(await within(ask).findByRole('alert')).toHaveTextContent(
        'Yıl kaydedildi; "2026-2027" pasif yapılamadı. Tekrar dene.',
      );
      expect(mockPush).not.toHaveBeenCalled();
      await user.click(yes());
      await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/seasons/s2'));
      expect(seasonsApi.create).toHaveBeenCalledTimes(1);
      expect(seasonsApi.update).toHaveBeenCalledTimes(2);
    });

    it('opens the added season when the question is left after that', async () => {
      (seasonsApi.update as jest.Mock).mockRejectedValue(new ProblemError(500, 'Internal'));
      const { user, ask, yes } = await addActive();
      await user.click(yes());
      await within(ask).findByRole('alert');
      await user.click(within(ask).getByRole('button', { name: 'Vazgeç' }));
      expect(mockPush).toHaveBeenCalledWith('/seasons/s2');
      expect(seasonsApi.create).toHaveBeenCalledTimes(1);
    });
  });

  it('keeps a refused season in the drawer with core’s reason', async () => {
    const user = userEvent.setup();
    (seasonsApi.create as jest.Mock).mockRejectedValue(
      new ProblemError(409, 'Conflict', { detail: 'season name exists' }),
    );
    render(<SeasonsPage />);
    await user.click(await screen.findByRole('button', { name: 'Yıl ekle' }));
    const dialog = await screen.findByRole('dialog', { name: 'Yıl ekle' });
    await user.type(within(dialog).getByLabelText('Ad'), '2026-2027');
    await user.click(within(dialog).getByRole('button', { name: 'Kaydet' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'Kayıt şu anki durumunda buna uygun değil',
    );
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('lists the seasons to a DK member, with no Yıl ekle', async () => {
    mockGroups = ['/UYELER/DK'];
    render(<SeasonsPage />);
    expect(await screen.findByRole('link', { name: '2026-2027' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Yıl ekle' })).not.toBeInTheDocument();
  });

  it('offers a DK member no Yıl ekle on an empty list either', async () => {
    mockGroups = ['/UYELER/DK'];
    (seasonsApi.list as jest.Mock).mockResolvedValue([]);
    render(<SeasonsPage />);
    expect(await screen.findByText('Henüz yıl yok')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Yıl ekle' })).not.toBeInTheDocument();
  });

  it('says when the list could not be read, and reads it again', async () => {
    const user = userEvent.setup();
    (seasonsApi.list as jest.Mock).mockRejectedValueOnce(new Error('down'));
    render(<SeasonsPage />);
    expect(await screen.findByText('Yıllar yüklenemedi')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Tekrar dene' }));
    expect(await screen.findByRole('link', { name: '2026-2027' })).toBeInTheDocument();
  });
});
