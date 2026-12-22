import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import MinutesPage from '@/app/(authorized)/(panel)/my-teams/[id]/meetings/[meetingId]/minutes/page';
import { useTeamWorkspace } from '@/components/workspace/TeamWorkspace';
import { ProblemError } from '@/lib/api/core';
import { workspacesApi, type Minutes, type WorkspaceRole } from '@/lib/api/workspaces';
import { ERASED, REMOVED, meeting, minutes, person } from '@/test/team-minutes';
import { summaryFor, task, TEAM } from '@/test/team-tasks';

jest.mock('next/navigation', () => ({
  useParams: () => ({ id: 'airlab', meetingId: 'm1' }),
  usePathname: () => '/my-teams/airlab/meetings/m1/minutes',
  useRouter: () => ({ push: jest.fn(), replace: jest.fn() }),
}));
jest.mock('@/context/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'me', username: 'lider', email: '', firstName: 'Deneme', lastName: 'Lider' },
  }),
}));
jest.mock('@/components/workspace/TeamWorkspace', () => ({
  ...jest.requireActual('@/components/workspace/TeamWorkspace'),
  useTeamWorkspace: jest.fn(),
}));
const ROSTER = [
  { id: 'u1', name: 'Ada Ateş', subTeams: ['cv'] },
  { id: 'u2', name: 'Berk Koç', subTeams: ['rl'] },
];
jest.mock('@/components/workspace/team-roster', () => ({
  ...jest.requireActual('@/components/workspace/team-roster'),
  useTeamRoster: (_: unknown, enabled: boolean) => (enabled ? ROSTER : []),
}));
jest.mock('@/lib/api/workspaces', () => ({
  ...jest.requireActual('@/lib/api/workspaces'),
  workspacesApi: {
    getMeeting: jest.fn(),
    getMinutes: jest.fn(),
    putMinutes: jest.fn(),
    publishMinutes: jest.fn(),
    addActionItem: jest.fn(),
  },
}));

const api = workspacesApi as jest.Mocked<typeof workspacesApi>;

function workspace(role: WorkspaceRole) {
  (useTeamWorkspace as jest.Mock).mockReturnValue({
    teamId: 'airlab',
    team: { ...TEAM, role },
    summary: summaryFor(role),
    summaryFailed: false,
    groupPages: role === 'leader',
    reload: jest.fn(),
  });
}

/** The page on the screen, without the sheet that only prints. */
async function open(read: Minutes) {
  api.getMinutes.mockResolvedValue(read);
  const view = render(<MinutesPage />);
  const page = within(view.container);
  await page.findByRole('navigation', { name: 'Toplantının bölümleri' });
  return page;
}

const changed = new ProblemError(409, 'Conflict', { code: 'minutes_changed' });

beforeAll(() => {
  jest.useFakeTimers({ now: new Date('2026-12-02T09:00:00Z'), advanceTimers: true });
});
afterAll(() => jest.useRealTimers());
beforeEach(() => {
  jest.resetAllMocks();
  workspace('leader');
  api.getMeeting.mockResolvedValue(meeting());
});

describe('a manager', () => {
  it('writes the notes and the decisions, and sends the chair back as it was read', async () => {
    const page = await open(minutes());
    expect(page.getByLabelText('Yöneten')).toHaveValue('u1');
    const save = page.getByRole('button', { name: 'Kaydet' });
    expect(save).toBeDisabled();
    api.putMinutes.mockResolvedValue(minutes({ version: 4, notes: 'Yeni not' }));
    fireEvent.change(page.getByLabelText('Notlar'), { target: { value: 'Yeni not' } });
    expect(page.getByText('Kaydedilmemiş değişiklik var')).toBeInTheDocument();
    await userEvent.click(save);
    expect(api.putMinutes).toHaveBeenCalledWith('airlab', 'm1', {
      version: 3,
      notes: 'Yeni not',
      decisions: ['YOLO ile başlanacak', 'Toplantı salıya alınacak'],
      chairId: 'u1',
    });
    await waitFor(() => expect(save).toBeDisabled());

    // The next save is over the version just written
    fireEvent.change(page.getByLabelText('Kararlar'), { target: { value: 'Tek karar' } });
    await userEvent.click(save);
    expect(api.putMinutes).toHaveBeenLastCalledWith(
      'airlab',
      'm1',
      expect.objectContaining({ version: 4, decisions: ['Tek karar'], chairId: 'u1' }),
    );
  });

  it('keeps what was typed when somebody else saved, and saves it over theirs on request', async () => {
    const page = await open(minutes());
    fireEvent.change(page.getByLabelText('Notlar'), { target: { value: 'Benim notum' } });
    api.putMinutes.mockRejectedValueOnce(changed);
    api.getMinutes.mockResolvedValue(
      minutes({ version: 5, notes: 'Onun notu', decisions: ['Onun kararı'] }),
    );
    await userEvent.click(page.getByRole('button', { name: 'Kaydet' }));
    expect(await page.findByText('Tutanak bu arada değişti')).toBeInTheDocument();
    expect(page.getByText('Onun notu')).toBeInTheDocument();
    expect(page.getByLabelText('Notlar')).toHaveValue('Benim notum');
    expect(page.getByRole('button', { name: 'Yayımla' })).toBeDisabled();

    api.putMinutes.mockResolvedValue(minutes({ version: 6, notes: 'Benim notum' }));
    await userEvent.click(page.getByRole('button', { name: 'Benimkini kaydet' }));
    // Their decision stays: only the notes were typed here
    expect(api.putMinutes).toHaveBeenLastCalledWith('airlab', 'm1', {
      version: 5,
      notes: 'Benim notum',
      decisions: ['Onun kararı'],
      chairId: 'u1',
    });
    await waitFor(() =>
      expect(page.queryByText('Tutanak bu arada değişti')).not.toBeInTheDocument(),
    );
  });

  it('takes the newer text only after asking', async () => {
    const page = await open(minutes());
    fireEvent.change(page.getByLabelText('Notlar'), { target: { value: 'Benim notum' } });
    api.putMinutes.mockRejectedValueOnce(changed);
    api.getMinutes.mockResolvedValue(minutes({ version: 5, notes: 'Onun notu' }));
    await userEvent.click(page.getByRole('button', { name: 'Kaydet' }));
    await userEvent.click(await page.findByRole('button', { name: 'Günceli al' }));
    expect(page.getByLabelText('Notlar')).toHaveValue('Benim notum');
    await userEvent.click(await screen.findByRole('button', { name: 'Değişiklikleri sil' }));
    await waitFor(() => expect(page.getByLabelText('Notlar')).toHaveValue('Onun notu'));
  });

  it('saves what is typed before it publishes, over the version it wrote', async () => {
    const page = await open(minutes({ state: 'none', version: 0, notes: '', decisions: [] }));
    expect(page.getByRole('button', { name: 'Yayımla' })).toBeDisabled();
    fireEvent.change(page.getByLabelText('Notlar'), { target: { value: 'İlk not' } });
    api.putMinutes.mockResolvedValue(minutes({ version: 1, notes: 'İlk not', decisions: [] }));
    api.publishMinutes.mockResolvedValue(
      minutes({ state: 'published', version: 2, publishedAt: '2026-12-02T09:00:00Z' }),
    );
    await userEvent.click(page.getByRole('button', { name: 'Yayımla' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Kaydet ve yayımla' }));
    await waitFor(() => expect(api.publishMinutes).toHaveBeenCalledWith('airlab', 'm1', 1));
    expect(api.putMinutes).toHaveBeenCalledTimes(1);
    expect(await page.findByText('Yayımlandı')).toBeInTheDocument();
    expect(page.queryByLabelText('Notlar')).not.toBeInTheDocument();
    expect(page.getByRole('button', { name: 'Düzenle' })).toBeInTheDocument();
  });

  it('does not publish a text somebody else changed: it opens the newer one', async () => {
    const page = await open(minutes());
    api.publishMinutes.mockRejectedValue(changed);
    api.getMinutes.mockResolvedValue(minutes({ version: 5, notes: 'Onun notu' }));
    await userEvent.click(page.getByRole('button', { name: 'Yayımla' }));
    const dialog = await screen.findByRole('alertdialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Yayımla' }));
    expect(await within(dialog).findByText(/bu arada değişti/)).toBeInTheDocument();
    await waitFor(() => expect(page.getByLabelText('Notlar')).toHaveValue('Onun notu'));
  });

  it('asks before leaving with a text not saved', async () => {
    const page = await open(minutes());
    fireEvent.change(page.getByLabelText('Notlar'), { target: { value: 'Yarım not' } });
    await userEvent.click(page.getByRole('link', { name: 'Toplantı' }));
    expect(
      await screen.findByRole('alertdialog', { name: 'Kaydedilmemiş değişiklikler silinsin mi?' }),
    ).toBeInTheDocument();
  });

  it('gives an action item out with a key of its own for each body', async () => {
    const page = await open(minutes());
    const keys: string[] = [];
    api.addActionItem.mockImplementation(async (_team, _meeting, _body, key) => {
      keys.push(key);
      if (keys.length < 3) throw new TypeError('Failed to fetch');
      return task();
    });
    await userEvent.click(page.getByRole('button', { name: 'Aksiyon maddesi ekle' }));
    const drawer = within(await screen.findByRole('dialog'));
    fireEvent.change(drawer.getByLabelText('Yapılacak iş'), { target: { value: 'Fiyat al' } });
    fireEvent.change(drawer.getByLabelText('Kişi'), { target: { value: 'u2' } });
    fireEvent.change(drawer.getByRole('textbox', { name: 'Son tarih' }), {
      target: { value: '08.12.2026 23:59' },
    });
    const send = drawer.getByRole('button', { name: 'Göreve çevir' });
    await userEvent.click(send);
    await waitFor(() => expect(drawer.getByRole('alert')).toBeInTheDocument());
    await userEvent.click(send);
    await waitFor(() => expect(keys).toHaveLength(2));
    // The network lost the first answer: the same body, the same key
    expect(keys[1]).toBe(keys[0]);
    expect(api.addActionItem.mock.calls[0][2]).toEqual({
      title: 'Fiyat al',
      userId: 'u2',
      dueAt: '2026-12-08T20:59:00.000Z',
    });
    fireEvent.change(drawer.getByLabelText('Yapılacak iş'), { target: { value: 'Fiyatı al' } });
    api.getMinutes.mockResolvedValue(
      minutes({
        actionItems: [
          {
            taskId: 't7',
            title: 'Fiyatı al',
            dueAt: '2026-12-08T20:59:00Z',
            assignee: person('u2', 'Berk', 'Koç'),
            archived: false,
          },
        ],
      }),
    );
    await waitFor(() => expect(send).toBeEnabled());
    await userEvent.click(send);
    await waitFor(() => expect(keys).toHaveLength(3));
    expect(keys[2]).not.toBe(keys[0]);
    expect(await page.findByRole('link', { name: 'Fiyatı al' })).toHaveAttribute(
      'href',
      '/my-teams/airlab/tasks/t7',
    );
  });

  it('offers only the people of the meeting’s scope for an action item', async () => {
    api.getMeeting.mockResolvedValue(meeting({ scope: ['cv'] }));
    const page = await open(minutes());
    await userEvent.click(page.getByRole('button', { name: 'Aksiyon maddesi ekle' }));
    const drawer = within(await screen.findByRole('dialog'));
    const options = within(drawer.getByLabelText('Kişi')).getAllByRole('option');
    expect(options.map((option) => option.textContent)).toEqual(['Seç', 'Ada Ateş']);
  });

  it('waits for the meeting to begin', async () => {
    api.getMeeting.mockResolvedValue(
      meeting({
        status: 'scheduled',
        startsAt: '2026-12-02T09:00:20Z',
        endsAt: '2026-12-02T10:00:00Z',
      }),
    );
    const page = await open(minutes({ state: 'none', version: 0, notes: '', decisions: [] }));
    expect(page.getByText('Tutanak toplantı başlayınca yazılır.')).toBeInTheDocument();
    expect(page.queryByLabelText('Notlar')).not.toBeInTheDocument();
    act(() => void jest.advanceTimersByTime(30_000));
    expect(await page.findByLabelText('Notlar')).toBeInTheDocument();
  });
});

describe('a reader', () => {
  const published = minutes({
    state: 'published',
    publishedAt: '2026-12-01T17:00:00Z',
    correctedAt: '2026-12-01T18:00:00Z',
    correctedBy: REMOVED,
    author: ERASED,
    can: { manage: false },
    participants: {
      counts: { present: 2, late: 1, excused: 0, absent: 4, pending: 0, notices: 0 },
      people: null,
    },
    actionItems: [
      {
        taskId: 't1',
        title: 'Sunucu fiyatı al',
        dueAt: '2026-12-08T20:59:00Z',
        assignee: person('u2', 'Berk', 'Koç'),
        archived: false,
      },
      {
        taskId: 't2',
        title: 'Rapor yaz',
        dueAt: '2026-12-08T20:59:00Z',
        assignee: person('me', 'Deneme', 'Üye'),
        archived: true,
      },
    ],
  });

  it('reads the published minutes and only counts who came', async () => {
    workspace('member');
    const page = await open(published);
    expect(page.getByText('Veri kümesi konuşuldu.')).toBeInTheDocument();
    expect(page.getByText('YOLO ile başlanacak')).toBeInTheDocument();
    expect(
      page.getByText(/Yazan Silinmiş kullanıcı · .* \(Adı artık saklanmıyor\)/),
    ).toBeInTheDocument();
    expect(page.getByText('Var 2 · Geç 1 · Mazeretli 0 · Yok 4')).toBeInTheDocument();
    expect(page.queryByText('Berk Koç (geç)')).not.toBeInTheDocument();
    expect(page.queryByRole('button', { name: 'Düzenle' })).not.toBeInTheDocument();
    expect(page.queryByRole('button', { name: 'Aksiyon maddesi ekle' })).not.toBeInTheDocument();
    // Only their own item opens its task
    expect(page.getByRole('link', { name: 'Rapor yaz' })).toBeInTheDocument();
    expect(page.queryByRole('link', { name: 'Sunucu fiyatı al' })).not.toBeInTheDocument();
  });

  it('prints a sheet with the meeting’s facts, beside the app', async () => {
    workspace('member');
    const print = jest.fn();
    window.print = print;
    const page = await open(published);
    await userEvent.click(page.getByRole('button', { name: 'Yazdır / PDF' }));
    expect(print).toHaveBeenCalledTimes(1);
    const sheet = document.querySelector('body > .print-sheet') as HTMLElement;
    expect(sheet).toHaveTextContent('AIR LAB · Toplantı tutanağı');
    expect(sheet).toHaveTextContent('AmaçHaftalık toplantı');
    expect(sheet).toHaveTextContent('Salı 1 Aralık 2026 18:00–19:30');
    expect(sheet).toHaveTextContent('YönetenAda Ateş');
    expect(sheet).toHaveTextContent('Katılımcı3 kişi');
    expect(sheet).toHaveTextContent('KonularCNN ödevi');
  });

  it('is told the minutes are not published', async () => {
    workspace('member');
    api.getMinutes.mockRejectedValue(
      new ProblemError(404, 'Not Found', { code: 'minutes_not_published' }),
    );
    render(<MinutesPage />);
    expect(await screen.findByText('Tutanak yayımlanmadı.')).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('is told plainly when this core has no minutes', async () => {
    api.getMinutes.mockRejectedValue(new ProblemError(404, 'Not Found'));
    render(<MinutesPage />);
    expect(await screen.findByText('Tutanak henüz açık değil')).toBeInTheDocument();
  });
});
