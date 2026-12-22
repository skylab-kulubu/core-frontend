import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { useAttendanceDisplays } from '@/components/scheduling/AttendanceDisplays';
import { attendanceDisplaysApi } from '@/lib/api/attendance-displays';
import { ProblemError } from '@/lib/api/core';
import type { EventSession } from '@/lib/api/sessions';

jest.mock('@/lib/api/attendance-displays', () => ({
  attendanceDisplaysApi: { list: jest.fn(), create: jest.fn(), revoke: jest.fn() },
}));
const mockSuccess = jest.fn();
jest.mock('@/lib/ui/use-notify', () => ({ useNotify: () => ({ success: mockSuccess }) }));

const list = attendanceDisplaysApi.list as jest.Mock;
const create = attendanceDisplaysApi.create as jest.Mock;
const revoke = attendanceDisplaysApi.revoke as jest.Mock;

const ADDRESS = 'https://yildizskylab.com/ekran/ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const session = (id: string, title: string, more: Partial<EventSession> = {}): EventSession => ({
  id,
  eventDayId: 'd1',
  title,
  speakerName: 'Ada',
  orderIndex: 0,
  sessionType: 'PANEL',
  ...more,
});
const timed = session('s1', 'Açılış', {
  startTime: '2026-12-24T09:00:00Z',
  endTime: '2026-12-24T10:00:00Z',
});
const untimed = session('s2', 'Serbest saat');
const sessions = [timed, untimed, { ...timed, id: 's3', title: 'İptal olan', cancelled: true }];

const link = {
  id: 'l1',
  label: 'Oditoryum perdesi',
  ttlSeconds: 60,
  state: 'active',
  createdByName: 'Ayşe Işık',
  createdAt: '2026-12-23T09:00:00Z',
};

function Host({
  canWrite = true,
  createBlock = null,
  from,
}: {
  canWrite?: boolean;
  createBlock?: string | null;
  from?: EventSession;
}) {
  const displays = useAttendanceDisplays({
    eventId: 'e1',
    sessions,
    canRead: true,
    canWrite,
    createBlock,
  });
  return (
    <>
      {displays.shown ? <button onClick={() => displays.open(from)}>Aç</button> : null}
      {displays.drawer}
    </>
  );
}

async function openDrawer(props: React.ComponentProps<typeof Host> = {}) {
  const user = userEvent.setup();
  render(<Host {...props} />);
  await user.click(await screen.findByRole('button', { name: 'Aç' }));
  return { user, drawer: await screen.findByRole('dialog', { name: 'Yoklama ekranı' }) };
}

beforeEach(() => {
  jest.clearAllMocks();
  list.mockResolvedValue({ items: [link] });
});

describe('Yoklama ekranı', () => {
  it.each([
    ['a core without the feature', new ProblemError(404, 'Not Found')],
    ['a refusal', new ProblemError(403, 'Forbidden')],
  ])('is not there with %s', async (_name, error) => {
    list.mockRejectedValue(error);
    render(<Host />);
    await waitFor(() => expect(list).toHaveBeenCalledWith('e1'));
    await act(async () => undefined);
    expect(screen.queryByRole('button', { name: 'Aç' })).not.toBeInTheDocument();
  });

  it('says a list it could not read, and reads it again', async () => {
    list.mockRejectedValue(new ProblemError(500, 'Internal Server Error'));
    const { user, drawer } = await openDrawer();
    expect(await within(drawer).findByText('Bağlantılar yüklenemedi')).toBeInTheDocument();
    list.mockResolvedValue({ items: [link] });
    await user.click(within(drawer).getByRole('button', { name: 'Yeniden dene' }));
    expect(await within(drawer).findByText('Oditoryum perdesi')).toBeInTheDocument();
  });

  it('makes a link, shows its address this once, and lists it without the address', async () => {
    const { user, drawer } = await openDrawer();
    expect(within(drawer).getByText(/Canlı yayın sahnesine koyma/)).toBeInTheDocument();
    create.mockResolvedValue({ ...link, id: 'l2', label: 'OBS', url: ADDRESS });

    await user.type(within(drawer).getByLabelText('Ad'), ' OBS ');
    await user.selectOptions(within(drawer).getByLabelText('Oturum'), 'Açılış');
    await user.selectOptions(within(drawer).getByLabelText(/QR süresi/), '120 saniye');
    await user.click(within(drawer).getByRole('button', { name: 'Bağlantı oluştur' }));

    expect(create).toHaveBeenCalledWith('e1', { label: 'OBS', sessionId: 's1', ttlSeconds: 120 });
    expect(await within(drawer).findByLabelText('Adres')).toHaveValue(ADDRESS);
    expect(within(drawer).getByLabelText('Adres')).toHaveFocus();
    expect(within(drawer).getByText(/en çok 5 ekranda/)).toBeInTheDocument();
    // The address would be lost with it
    expect(within(drawer).queryByRole('button', { name: 'Yeni bağlantı' })).toBeNull();
    const preview = within(drawer).getByRole('link', { name: 'Önizle' });
    expect(preview).toHaveAttribute('href', ADDRESS);
    expect(preview).toHaveAttribute('target', '_blank');
    expect(preview).toHaveAttribute('rel', 'noopener noreferrer');
    await user.click(within(drawer).getByRole('button', { name: 'Kopyala' }));
    await expect(navigator.clipboard.readText()).resolves.toBe(ADDRESS);

    await user.click(within(drawer).getByRole('button', { name: 'Yeni bağlantı' }));
    expect(within(drawer).queryByLabelText('Adres')).not.toBeInTheDocument();
    expect(within(drawer).getByLabelText('Ad')).toHaveValue('');
  });

  it.each(['Kopyala', 'Önizle'])(
    'asks before closing over an address nobody took, and no more after %s',
    async (name) => {
      const { user, drawer } = await openDrawer();
      create.mockResolvedValue({ ...link, url: ADDRESS });
      await user.type(within(drawer).getByLabelText('Ad'), 'Perde');
      await user.click(within(drawer).getByRole('button', { name: 'Bağlantı oluştur' }));
      await within(drawer).findByLabelText('Adres');

      await user.keyboard('{Escape}');
      const question = await screen.findByRole('alertdialog', { name: /Adres kopyalanmadı/ });
      expect(within(question).getByRole('button', { name: 'Kapat' })).toBeInTheDocument();
      await user.click(within(question).getByRole('button', { name: 'Vazgeç' }));
      await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
      expect(within(drawer).getByLabelText('Adres')).toHaveValue(ADDRESS);

      await user.click(within(drawer).getByRole(name === 'Önizle' ? 'link' : 'button', { name }));
      await within(drawer).findByRole('button', { name: 'Yeni bağlantı' });
      await user.keyboard('{Escape}');
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    },
  );

  it.each([403, 404])(
    'says it cannot read the links when core answers %i while open',
    async (status) => {
      list.mockResolvedValueOnce({ items: [link] });
      list.mockRejectedValue(new ProblemError(status, 'x'));
      const { drawer } = await openDrawer();
      expect(await within(drawer).findByText('Bağlantılar okunamıyor')).toBeInTheDocument();
      expect(within(drawer).queryByText('Açık bağlantı yok.')).not.toBeInTheDocument();
    },
  );

  it('follows the clock unless a session with times is picked', async () => {
    const { user, drawer } = await openDrawer({ from: untimed });
    const pick = within(drawer).getByLabelText('Oturum');
    expect(pick).toHaveValue('');
    expect(within(pick).getByRole('option', { name: 'Serbest saat (saati yok)' })).toBeDisabled();
    expect(within(pick).queryByRole('option', { name: /İptal olan/ })).not.toBeInTheDocument();
    create.mockResolvedValue({ ...link, url: ADDRESS });
    await user.type(within(drawer).getByLabelText('Ad'), 'Perde');
    await user.click(within(drawer).getByRole('button', { name: 'Bağlantı oluştur' }));
    expect(create).toHaveBeenCalledWith('e1', { label: 'Perde', ttlSeconds: 60 });
  });

  it('starts on the session whose row opened it', async () => {
    const { drawer } = await openDrawer({ from: timed });
    expect(within(drawer).getByLabelText('Oturum')).toHaveValue('s1');
  });

  it('wants a name, and says why core made none', async () => {
    const { user, drawer } = await openDrawer();
    await user.click(within(drawer).getByRole('button', { name: 'Bağlantı oluştur' }));
    expect(within(drawer).getByRole('alert')).toHaveTextContent('Ad gerekli.');
    expect(create).not.toHaveBeenCalled();
    create.mockRejectedValue(
      new ProblemError(403, 'Forbidden', {
        code: 'event_closed',
        fields: { reason: 'event_ended' },
      }),
    );
    await user.type(within(drawer).getByLabelText('Ad'), 'Perde');
    await user.click(within(drawer).getByRole('button', { name: 'Bağlantı oluştur' }));
    expect(await within(drawer).findByText('Etkinlik bitmiş.')).toBeInTheDocument();
  });

  it('lists the open links with who made them, and revokes one', async () => {
    list.mockResolvedValue({
      items: [link, { ...link, id: 'l0', label: 'Eski perde', state: 'revoked' }],
    });
    const { user, drawer } = await openDrawer();
    expect(within(drawer).getByText(/Ayşe Işık/)).toBeInTheDocument();
    expect(within(drawer).queryByText('Eski perde')).not.toBeInTheDocument();
    expect(within(drawer).getByText(/Kapı görevlisini çıkarınca/)).toBeInTheDocument();

    revoke.mockResolvedValue(undefined);
    list.mockResolvedValue({ items: [] });
    await user.click(within(drawer).getByRole('button', { name: 'İptal et: Oditoryum perdesi' }));
    const question = await screen.findByRole('alertdialog');
    expect(revoke).not.toHaveBeenCalled();
    await user.click(within(question).getByRole('button', { name: 'İptal et' }));
    await waitFor(() => expect(revoke).toHaveBeenCalledWith('e1', 'l1'));
    expect(await within(drawer).findByText('Açık bağlantı yok.')).toBeInTheDocument();
  });

  it('on a closed event makes none but still revokes', async () => {
    const { drawer } = await openDrawer({
      createBlock: 'Etkinlik bitmiş; yeni bağlantı oluşturulmaz.',
    });
    expect(within(drawer).getByText(/yeni bağlantı oluşturulmaz/)).toBeInTheDocument();
    expect(within(drawer).queryByLabelText('Ad')).not.toBeInTheDocument();
    expect(within(drawer).getByRole('button', { name: /^İptal et/ })).toBeInTheDocument();
  });

  it('is read only for who does not work the door (DK)', async () => {
    const { drawer } = await openDrawer({ canWrite: false });
    expect(within(drawer).getByText('Oditoryum perdesi')).toBeInTheDocument();
    expect(within(drawer).getByText(/Canlı yayın sahnesine koyma/)).toBeInTheDocument();
    expect(within(drawer).queryByLabelText('Ad')).not.toBeInTheDocument();
    expect(within(drawer).queryByRole('button', { name: /^İptal et/ })).not.toBeInTheDocument();
  });
});
