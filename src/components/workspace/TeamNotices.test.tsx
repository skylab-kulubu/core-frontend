import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TeamNotices } from '@/components/workspace/TeamNotices';
import type { TeamWorkspaceValue } from '@/components/workspace/TeamWorkspace';
import { ProblemError } from '@/lib/api/core';
import { noticesApi, type TeamNotice } from '@/lib/api/workspace-notices';
import type { WorkspaceRole } from '@/lib/api/workspaces';
import { useCapabilities } from '@/lib/capabilities-context';
import { notice } from '@/test/team-notices';
import { summaryFor, TEAM } from '@/test/team-tasks';

jest.mock('@/lib/api/workspace-notices', () => ({
  noticesApi: { list: jest.fn(), create: jest.fn(), update: jest.fn(), archive: jest.fn() },
}));
jest.mock('@/lib/capabilities-context', () => ({ useCapabilities: jest.fn() }));
const mockSuccess = jest.fn();
const mockWithAction = jest.fn();
const mockUndoable = jest.fn();
jest.mock('@/lib/ui/use-notify', () => ({
  useNotify: () => ({
    success: mockSuccess,
    withAction: mockWithAction,
    undoable: mockUndoable,
  }),
}));

const api = noticesApi as jest.Mocked<typeof noticesApi>;
const MAIL = 'https://notify.yildizskylab.com/mail-tasks/create';

function features(teamNotices: boolean | undefined) {
  (useCapabilities as jest.Mock).mockReturnValue({
    status: 'ready',
    data: { features: { teamNotices } },
  });
}

function workspace(role: WorkspaceRole): TeamWorkspaceValue {
  return {
    teamId: 'airlab',
    team: { ...TEAM, role },
    summary: summaryFor(role),
    summaryFailed: false,
    groupPages: role === 'leader',
    outside: role === 'reader',
    reload: jest.fn(),
  } as TeamWorkspaceValue;
}
const show = (role: WorkspaceRole) => render(<TeamNotices workspace={workspace(role)} />);
/** What a role is shown: the writers may change it. */
const asCore = (role: WorkspaceRole, over: Partial<TeamNotice> = {}) =>
  notice({ can: { edit: role !== 'member' && role !== 'reader' }, ...over });

beforeAll(() => {
  jest.useFakeTimers({ now: new Date('2026-12-02T09:00:00Z'), advanceTimers: true });
});
afterAll(() => jest.useRealTimers());
beforeEach(() => {
  jest.clearAllMocks();
  features(true);
  api.list.mockResolvedValue([asCore('leader')]);
});

it('draws and asks nothing while core has no notices', async () => {
  for (const off of [false, undefined]) {
    features(off);
    const { container, unmount } = show('leader');
    await act(async () => {});
    expect(container).toHaveTextContent('');
    unmount();
  }
  expect(api.list).not.toHaveBeenCalled();
});

it('draws nothing on a 404, nor while the capabilities are unread', async () => {
  api.list.mockRejectedValue(new ProblemError(404, 'x', { code: 'workspace_not_found' }));
  const first = show('leader');
  await waitFor(() => expect(first.container).toHaveTextContent(''));
  first.unmount();
  (useCapabilities as jest.Mock).mockReturnValue({ status: 'failed' });
  const second = show('leader');
  expect(second.container).toHaveTextContent('');
  await waitFor(() => expect(api.list).toHaveBeenCalledTimes(2));
  expect(second.container).toHaveTextContent('');
});

it('shows a member the notices to read alone', async () => {
  api.list.mockResolvedValue([
    asCore('member', { pinned: true, pinnedUntil: '2026-12-08T21:00:00Z', scope: ['cv'] }),
    asCore('member', { id: 'n2', body: 'İkinci', author: null }),
  ]);
  show('member');
  const rows = within(await screen.findByRole('list', { name: 'Notlar' })).getAllByRole('listitem');
  expect(rows[0]).toHaveTextContent('Sabit');
  expect(rows[0]).toHaveTextContent('CV');
  expect(rows[0]).toHaveTextContent('Ayşe Kaya');
  expect(screen.getByText('Zoom').tagName).toBe('STRONG');
  expect(rows[1]).toHaveTextContent('Silinmiş kullanıcı');
  expect(screen.queryByRole('button')).not.toBeInTheDocument();
});

it('draws no card for a member of a Team without notices', async () => {
  api.list.mockResolvedValue([]);
  const { container } = show('member');
  await waitFor(() => expect(container).toHaveTextContent(''));
});

it('never runs what a notice’s text holds', async () => {
  api.list.mockResolvedValue([
    asCore('member', {
      body: '<img src=x onerror="alert(1)"><script>alert(1)</script>\n[a](javascript:alert(1)) [b](data:text/html,x) [c](https://ornek.test/a)',
    }),
  ]);
  const { container } = show('member');
  expect(await screen.findByRole('link', { name: 'c' })).toHaveAttribute(
    'href',
    'https://ornek.test/a',
  );
  expect(screen.getAllByRole('link')).toHaveLength(1);
  expect(container.querySelector('img, script')).toBeNull();
  expect(container).toHaveTextContent('onerror="alert(1)"');
});

it('adds one, pinned for a week, and offers the mail', async () => {
  const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
  api.list.mockResolvedValue([]);
  api.create.mockResolvedValue(notice());
  show('leader');
  expect(await screen.findByText('Not yok')).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Not ekle' }));
  const drawer = await screen.findByRole('dialog', { name: 'Not ekle' });
  const field = within(drawer).getByRole('textbox', { name: 'Not' });
  expect(field).toHaveAccessibleDescription('Sağlık bilgisi yazma. 0/1000');
  await user.click(within(drawer).getByRole('button', { name: 'Ekle' }));
  expect(await within(drawer).findByRole('alert')).toHaveTextContent('Notu yaz.');
  expect(api.create).not.toHaveBeenCalled();

  await user.type(field, 'Salon değişti');
  await user.selectOptions(within(drawer).getByLabelText('Üstte sabitle'), '1 hafta');
  await user.click(within(drawer).getByRole('button', { name: 'Ekle' }));
  await waitFor(() => expect(mockWithAction).toHaveBeenCalled());
  const [team, body] = api.create.mock.calls[0];
  expect(team).toBe('airlab');
  expect(body).toMatchObject({ body: 'Salon değişti', scope: [] });
  expect(body.pinnedUntil).toMatch(/^2026-12-09T/);

  const [title, label, open] = mockWithAction.mock.calls[0];
  expect([title, label]).toEqual(['Not eklendi', 'E-postayla da gönder']);
  const opened = jest.spyOn(window, 'open').mockReturnValue(null);
  open();
  expect(opened).toHaveBeenCalledWith(MAIL, '_blank', 'noopener,noreferrer');
  opened.mockRestore();
});

it('writes a Sub-team’s Leader’s for their Sub-team', async () => {
  const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
  api.create.mockResolvedValue(notice());
  show('subteam_leader');
  await user.click(await screen.findByRole('button', { name: 'Not ekle' }));
  const drawer = await screen.findByRole('dialog', { name: 'Not ekle' });
  expect(within(drawer).queryByLabelText('Bütün ekip')).not.toBeInTheDocument();
  await user.type(within(drawer).getByRole('textbox', { name: 'Not' }), 'Salon');
  await user.click(within(drawer).getByRole('button', { name: 'Ekle' }));
  await waitFor(() =>
    expect(api.create).toHaveBeenCalledWith('airlab', { body: 'Salon', scope: ['cv'] }),
  );
});

it('does not write the same one twice when core’s answer is lost', async () => {
  const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
  api.list.mockResolvedValue([]);
  api.create.mockImplementation(async () => {
    api.list.mockResolvedValue([asCore('leader', { id: 'yeni', body: 'Salon' })]);
    throw new TypeError('Failed to fetch');
  });
  show('leader');
  await user.click(await screen.findByRole('button', { name: 'Not ekle' }));
  const drawer = await screen.findByRole('dialog', { name: 'Not ekle' });
  await user.type(within(drawer).getByRole('textbox', { name: 'Not' }), 'Salon');
  await user.click(within(drawer).getByRole('button', { name: 'Ekle' }));
  await waitFor(() => expect(mockWithAction).toHaveBeenCalled());
  expect(api.create).toHaveBeenCalledTimes(1);
});

it('takes a pin off, and links the mail', async () => {
  const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
  api.list.mockResolvedValue([
    asCore('leader', { pinned: true, pinnedUntil: '2026-12-08T21:00:00Z' }),
  ]);
  api.update.mockResolvedValue(notice());
  show('leader');
  await user.click(
    await screen.findByRole('button', { name: "Bu hafta toplantı Zoom'da.: eylemler" }),
  );
  expect(await screen.findByRole('menuitem', { name: 'E-postayla da gönder' })).toHaveAttribute(
    'href',
    MAIL,
  );
  await user.click(screen.getByRole('menuitem', { name: 'Düzenle' }));
  const drawer = await screen.findByRole('dialog', { name: 'Notu düzenle' });
  const pin = within(drawer).getByLabelText('Üstte sabitle');
  expect(pin).toHaveDisplayValue('9 Aralık 00:00 tarihine kadar');
  await user.selectOptions(pin, 'Hayır');
  await user.click(within(drawer).getByRole('button', { name: 'Kaydet' }));
  await waitFor(() =>
    expect(api.update).toHaveBeenCalledWith('airlab', 'n1', { pinnedUntil: null }),
  );
});

it('archives one, and brings it back from Arşiv', async () => {
  const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
  api.archive.mockResolvedValue(undefined);
  api.update.mockResolvedValue(notice());
  show('privileged');
  await user.click(await screen.findByRole('button', { name: /eylemler$/ }));
  // Who leads no Team has none to mail there
  expect(screen.queryByRole('menuitem', { name: 'E-postayla da gönder' })).not.toBeInTheDocument();
  await user.click(await screen.findByRole('menuitem', { name: 'Arşivle' }));
  const dialog = await screen.findByRole('alertdialog', { name: 'Not arşivlensin mi?' });
  await user.click(within(dialog).getByRole('button', { name: 'Arşivle' }));
  await waitFor(() => expect(api.archive).toHaveBeenCalledWith('airlab', 'n1'));
  await waitFor(() => expect(mockUndoable).toHaveBeenCalled());

  api.list.mockResolvedValue([asCore('leader', { archivedAt: '2026-12-02T09:00:00Z' })]);
  await user.click(screen.getByRole('button', { name: 'Arşiv' }));
  expect(api.list).toHaveBeenLastCalledWith('airlab', true);
  await screen.findByRole('list', { name: 'Arşivdeki notlar' });
  expect(screen.queryByRole('button', { name: 'Not ekle' })).not.toBeInTheDocument();
  await user.click(await screen.findByRole('button', { name: /eylemler$/ }));
  expect(screen.queryByRole('menuitem', { name: 'Düzenle' })).not.toBeInTheDocument();
  await user.click(await screen.findByRole('menuitem', { name: 'Arşivden çıkar' }));
  await waitFor(() => expect(api.update).toHaveBeenCalledWith('airlab', 'n1', { archived: false }));
});

it('gives a reader the archive, and nothing to write with', async () => {
  const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
  api.list.mockResolvedValue([]);
  show('reader');
  expect(await screen.findByText('Not yok')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Not ekle' })).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Arşiv' }));
  expect(await screen.findByText('Arşiv boş')).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Notlara dön' }));
  expect(await screen.findByText('Not yok')).toBeInTheDocument();
});

it('keeps the older ones behind a button, and asks again after a failure', async () => {
  const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
  api.list.mockRejectedValueOnce(new ProblemError(503, 'x', { code: 'directory_unavailable' }));
  api.list.mockResolvedValue(
    Array.from({ length: 5 }, (_, i) => asCore('member', { id: `n${i}`, body: `Not ${i}` })),
  );
  show('member');
  expect(await screen.findByRole('alert')).toHaveTextContent('Ekip bilgisi şu an okunamıyor');
  await user.click(screen.getByRole('button', { name: 'Tekrar dene' }));
  await screen.findByText('Not 2');
  expect(screen.queryByText('Not 3')).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Hepsini göster (5)' }));
  expect(screen.getByText('Not 4')).toBeInTheDocument();
});

/** Archives the one notice shown, and gives the toast's Geri al. */
async function archiveIt(
  user: ReturnType<typeof userEvent.setup>,
): Promise<() => Promise<unknown>> {
  await user.click(await screen.findByRole('button', { name: /eylemler$/ }));
  await user.click(await screen.findByRole('menuitem', { name: 'Arşivle' }));
  const dialog = await screen.findByRole('alertdialog', { name: 'Not arşivlensin mi?' });
  await user.click(within(dialog).getByRole('button', { name: 'Arşivle' }));
  await waitFor(() => expect(mockUndoable).toHaveBeenCalled());
  await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
  return mockUndoable.mock.calls[0][1];
}

/** core's two lists, as its writes leave them. */
function twoLists(startArchived: boolean) {
  let archived = startArchived;
  api.list.mockImplementation(async (_team, wants = false) =>
    wants === archived
      ? [asCore('leader', { archivedAt: archived ? '2026-12-02T09:00:00Z' : null })]
      : [],
  );
  return (value: boolean) => {
    archived = value;
  };
}

it('shows Arşiv as it is after Geri al is pressed from there', async () => {
  const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
  const set = twoLists(false);
  api.archive.mockImplementation(async () => set(true));
  api.update.mockImplementation(async () => {
    set(false);
    return notice();
  });
  show('leader');
  const undo = await archiveIt(user);
  await user.click(screen.getByRole('button', { name: 'Arşiv' }));
  await screen.findByRole('list', { name: 'Arşivdeki notlar' });
  await act(async () => void (await undo()));
  expect(await screen.findByText('Arşiv boş')).toBeInTheDocument();
  expect(screen.queryByText('Yükleniyor…')).not.toBeInTheDocument();
});

it('shows Notlar when the reader goes back before a restore ends', async () => {
  const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
  const set = twoLists(true);
  let answer = () => {};
  api.update.mockImplementation(
    () =>
      new Promise((resolve) => {
        answer = () => {
          set(false);
          resolve(notice());
        };
      }),
  );
  show('leader');
  await user.click(await screen.findByRole('button', { name: 'Arşiv' }));
  await user.click(await screen.findByRole('button', { name: /eylemler$/ }));
  await user.click(await screen.findByRole('menuitem', { name: 'Arşivden çıkar' }));
  await user.click(screen.getByRole('button', { name: 'Notlara dön' }));
  expect(await screen.findByText('Not yok')).toBeInTheDocument();
  await act(async () => answer());
  expect(await screen.findByRole('list', { name: 'Notlar' })).toBeInTheDocument();
  expect(screen.queryByText('Yükleniyor…')).not.toBeInTheDocument();
});

it('keeps a text that is too long whole, and does not send it', async () => {
  const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
  api.create.mockResolvedValue(notice());
  show('leader');
  await user.click(await screen.findByRole('button', { name: 'Not ekle' }));
  const drawer = await screen.findByRole('dialog', { name: 'Not ekle' });
  const field = within(drawer).getByRole('textbox', { name: 'Not' });
  const add = within(drawer).getByRole('button', { name: 'Ekle' });
  await user.click(field);
  // An emoji counts as one, as in core
  await user.paste(`😀${'a'.repeat(1000)}`);
  expect(field).toHaveValue(`😀${'a'.repeat(1000)}`);
  expect(within(drawer).getByText('1001/1000')).toBeInTheDocument();
  expect(field).toBeInvalid();
  expect(add).toBeDisabled();
  await user.type(field, '{Backspace}');
  expect(within(drawer).getByText('1000/1000')).toBeInTheDocument();
  expect(field).toBeValid();
  await user.click(add);
  await waitFor(() => expect(api.create).toHaveBeenCalledTimes(1));
});
