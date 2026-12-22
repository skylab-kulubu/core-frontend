import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import PollPage from '@/app/(authorized)/(panel)/my-teams/[id]/polls/[pollId]/page';
import { useTeamWorkspace } from '@/components/workspace/TeamWorkspace';
import { ProblemError } from '@/lib/api/core';
import { workspacesApi, type Poll, type WorkspaceRole } from '@/lib/api/workspaces';
import { applyVote } from '@/lib/team-polls';
import { choice, option, poll } from '@/test/team-polls';
import { summaryFor, task, TEAM } from '@/test/team-tasks';

const mockPush = jest.fn();
jest.mock('next/navigation', () => ({
  useParams: () => ({ id: 'airlab', pollId: 'p1' }),
  usePathname: () => '/my-teams/airlab/polls/p1',
  useRouter: () => ({ push: mockPush, replace: jest.fn() }),
}));
jest.mock('@/components/workspace/TeamWorkspace', () => ({
  ...jest.requireActual('@/components/workspace/TeamWorkspace'),
  useTeamWorkspace: jest.fn(),
}));
jest.mock('@/lib/api/workspaces', () => ({
  ...jest.requireActual('@/lib/api/workspaces'),
  workspacesApi: {
    getPoll: jest.fn(),
    updatePoll: jest.fn(),
    closePoll: jest.fn(),
    archivePoll: jest.fn(),
    restorePoll: jest.fn(),
    vote: jest.fn(),
    addPollOption: jest.fn(),
    removePollOption: jest.fn(),
    optionToTask: jest.fn(),
  },
}));

const api = workspacesApi as jest.Mocked<typeof workspacesApi>;
const MANAGER = { manage: true, vote: true, addOption: true };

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

async function open(read: Poll) {
  api.getPoll.mockResolvedValue(read);
  render(<PollPage />);
  await screen.findByRole('group', { name: 'Oylama komutları' });
}

/** An answer held back until the test gives it. */
function held<T>() {
  let give!: (value: T) => void;
  let refuse!: (cause: unknown) => void;
  const promise = new Promise<T>((resolve, reject) => {
    give = resolve;
    refuse = reject;
  });
  return { promise, give, refuse };
}

const idea = (title: string) => within(screen.getByRole('group', { name: `${title}: oyun` }));

beforeAll(() => {
  jest.useFakeTimers({ now: new Date('2026-12-02T09:00:00Z'), advanceTimers: true });
});
afterAll(() => jest.useRealTimers());
beforeEach(() => {
  jest.resetAllMocks();
  workspace('member');
});

describe('voting', () => {
  it('shows a vote at once and sends it in the body', async () => {
    await open(poll());
    expect(
      screen.getByText('Az kişilik oylamada sayılar kimin ne dediğini belli edebilir.'),
    ).toBeInTheDocument();
    const answer = held<Poll>();
    api.vote.mockReturnValue(answer.promise);
    await userEvent.click(idea('Drone').getByRole('button', { name: 'Destek' }));
    expect(idea('Drone').getByRole('button', { name: 'Destek' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByText('32 puan')).toBeInTheDocument();
    expect(api.vote).toHaveBeenCalledWith('airlab', 'p1', 'o1', 1);
    // Somebody else voted meanwhile: core's counts win
    const read = applyVote(poll(), 'o1', 1);
    read.options[0].result = { support: 5, neutral: 1, against: 2, score: 42 };
    await act(async () => answer.give(read));
    expect(screen.getByText('42 puan')).toBeInTheDocument();
  });

  it('takes a vote back with the same button', async () => {
    const mine = applyVote(poll(), 'o1', 1);
    await open(mine);
    api.vote.mockResolvedValue(poll());
    await userEvent.click(idea('Drone').getByRole('button', { name: 'Destek' }));
    await waitFor(() => expect(api.vote).toHaveBeenCalledWith('airlab', 'p1', 'o1', null));
    expect(idea('Drone').getByRole('button', { name: 'Destek' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
  });

  it('shows the choice before again when core refuses, and says why', async () => {
    const mine = applyVote(poll(), 'o1', 1);
    await open(mine);
    const answer = held<Poll>();
    api.vote.mockReturnValue(answer.promise);
    await userEvent.click(idea('Drone').getByRole('button', { name: 'Karşı' }));
    expect(screen.getByText('17 puan')).toBeInTheDocument();
    await act(async () =>
      answer.refuse(new ProblemError(409, 'Conflict', { code: 'poll_archived' })),
    );
    expect(await screen.findByRole('alert')).toHaveTextContent('Oylama arşivde.');
    expect(screen.getByText('32 puan')).toBeInTheDocument();
    expect(idea('Drone').getByRole('button', { name: 'Destek' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await waitFor(() => expect(api.getPoll).toHaveBeenCalledTimes(2));
  });

  it('sends quick votes one after another; an answer never hides the one still going', async () => {
    await open(poll());
    const first = held<Poll>();
    api.vote.mockReturnValueOnce(first.promise);
    await userEvent.click(idea('Drone').getByRole('button', { name: 'Destek' }));
    await userEvent.click(idea('Robot kol').getByRole('button', { name: 'Karşı' }));
    expect(api.vote).toHaveBeenCalledTimes(1);
    const second = held<Poll>();
    api.vote.mockReturnValueOnce(second.promise);
    const one = applyVote(poll(), 'o1', 1);
    await act(async () => first.give(one));
    await waitFor(() => expect(api.vote).toHaveBeenLastCalledWith('airlab', 'p1', 'o2', -1));
    expect(idea('Robot kol').getByRole('button', { name: 'Karşı' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await act(async () => second.give(applyVote(one, 'o2', -1)));
    expect(idea('Drone').getByRole('button', { name: 'Destek' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  it('hides the counts until the close, only saying how many voted', async () => {
    await open(
      poll({
        resultVisibility: 'after_close',
        resultsVisible: false,
        options: [option({ result: null })],
      }),
    );
    expect(screen.getByText(/6 kişi oy verdi/)).toBeInTheDocument();
    expect(screen.getByText('Sayılar oylama kapanınca görünür.')).toBeInTheDocument();
    expect(screen.queryByText(/puan/)).not.toBeInTheDocument();
    api.vote.mockReturnValue(new Promise(() => {}));
    await userEvent.click(idea('Drone').getByRole('button', { name: 'Nötr' }));
    expect(screen.getByText(/7 kişi oy verdi/)).toBeInTheDocument();
    expect(screen.queryByText(/puan/)).not.toBeInTheDocument();
  });

  it('chooses one, and takes it back', async () => {
    await open(choice('single'));
    expect(screen.getByRole('radio', { name: 'Salı' })).toBeChecked();
    api.vote.mockImplementation(async (_team, _poll, id, value) =>
      applyVote(choice('single'), id, value),
    );
    await userEvent.click(screen.getByRole('radio', { name: 'Perşembe' }));
    expect(screen.getByRole('radio', { name: 'Perşembe' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Salı' })).not.toBeChecked();
    await userEvent.click(screen.getByRole('button', { name: 'Oyumu geri al' }));
    await waitFor(() => expect(api.vote).toHaveBeenLastCalledWith('airlab', 'p1', 'o2', null));
  });

  it('chooses several', async () => {
    await open(choice('multi'));
    api.vote.mockImplementation(async (_team, _poll, id, value) =>
      applyVote(choice('multi'), id, value),
    );
    await userEvent.click(screen.getByRole('checkbox', { name: 'Perşembe' }));
    expect(screen.getByRole('checkbox', { name: 'Salı' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Perşembe' })).toBeChecked();
    expect(screen.queryByRole('button', { name: 'Oyumu geri al' })).not.toBeInTheDocument();
  });

  it('gives no vote to a manager outside the scope', async () => {
    workspace('privileged');
    await open(poll({ can: { manage: true, vote: false, addOption: true } }));
    expect(screen.getByText('Yalnız kapsamdakiler oy verir.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Destek' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ayarlar' })).toBeInTheDocument();
  });

  it('reads the poll again when it closes', async () => {
    await open(poll({ closesAt: '2026-12-02T09:00:30Z' }));
    api.getPoll.mockResolvedValue(
      poll({
        status: 'closed',
        closedAt: '2026-12-02T09:00:30Z',
        can: { manage: false, vote: false, addOption: false },
      }),
    );
    act(() => void jest.advanceTimersByTime(60_000));
    expect(await screen.findByText('Kapandı')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Destek' })).not.toBeInTheDocument();
  });
});

it('lets a member add an idea, and says when theirs are ten', async () => {
  await open(poll());
  expect(screen.queryByRole('button', { name: 'Ayarlar' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Drone: eylemler' })).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Fikir ekle' }));
  const drawer = within(await screen.findByRole('dialog', { name: 'Fikir ekle' }));
  fireEvent.change(drawer.getByLabelText('Başlık'), { target: { value: 'Roket' } });
  api.addPollOption.mockRejectedValueOnce(
    new ProblemError(409, 'Conflict', { code: 'too_many_own_options' }),
  );
  await userEvent.click(drawer.getByRole('button', { name: 'Ekle' }));
  expect(await drawer.findByRole('alert')).toHaveTextContent('en çok 10 seçenek');
  api.addPollOption.mockResolvedValue(poll());
  await userEvent.click(drawer.getByRole('button', { name: 'Ekle' }));
  await waitFor(() =>
    expect(api.addPollOption).toHaveBeenLastCalledWith('airlab', 'p1', {
      title: 'Roket',
      description: '',
      link: '',
    }),
  );
  await waitFor(() => expect(api.getPoll).toHaveBeenCalledTimes(2));
});

describe('a manager', () => {
  beforeEach(() => workspace('leader'));

  it('changes one weight without touching the others', async () => {
    await open(poll({ can: MANAGER }));
    await userEvent.click(screen.getByRole('button', { name: 'Ayarlar' }));
    const drawer = within(await screen.findByRole('dialog', { name: 'Oylama ayarları' }));
    expect(drawer.getByText('Oy verildikten sonra değişmez.')).toBeInTheDocument();
    fireEvent.change(drawer.getByLabelText('Karşı'), { target: { value: '-10' } });
    api.updatePoll.mockResolvedValue(
      poll({ can: MANAGER, weights: { support: 10, neutral: 2, against: -10 } }),
    );
    await userEvent.click(drawer.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() =>
      expect(api.updatePoll).toHaveBeenCalledWith('airlab', 'p1', { weights: { against: -10 } }),
    );
    expect(await screen.findByText('Puan: Destek 10 · Nötr 2 · Karşı -10')).toBeInTheDocument();
  });

  it('closes it with what was decided', async () => {
    await open(poll({ can: MANAGER }));
    await userEvent.click(screen.getByRole('button', { name: 'Oylamayı kapat' }));
    const dialog = within(await screen.findByRole('alertdialog'));
    fireEvent.change(dialog.getByLabelText('Karar (isteğe bağlı)'), {
      target: { value: 'Drone yapılacak' },
    });
    const closed = poll({
      status: 'closed',
      closedAt: '2026-12-02T09:00:00Z',
      outcome: 'Drone yapılacak',
      can: { manage: true, vote: false, addOption: false },
    });
    api.closePoll.mockResolvedValue(closed);
    api.getPoll.mockResolvedValue(closed);
    await userEvent.click(dialog.getByRole('button', { name: 'Oylamayı kapat' }));
    await waitFor(() =>
      expect(api.closePoll).toHaveBeenCalledWith('airlab', 'p1', 'Drone yapılacak'),
    );
    expect(await screen.findByRole('button', { name: 'Kararı düzenle' })).toBeInTheDocument();
    expect(screen.getByText('Drone yapılacak')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Fikir ekle' })).not.toBeInTheDocument();
  });

  it('takes an option out after asking', async () => {
    await open(poll({ can: MANAGER }));
    await userEvent.click(screen.getByRole('button', { name: 'Drone: eylemler' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Kaldır' }));
    const dialog = within(await screen.findByRole('alertdialog'));
    expect(dialog.getByText(/Verilen oylar da silinir/)).toBeInTheDocument();
    api.removePollOption.mockResolvedValue(undefined);
    await userEvent.click(dialog.getByRole('button', { name: 'Kaldır' }));
    await waitFor(() => expect(api.removePollOption).toHaveBeenCalledWith('airlab', 'p1', 'o1'));
  });

  it('makes a closed poll’s option a draft task and opens it; one with a task links to it', async () => {
    await open(
      poll({
        status: 'closed',
        closedAt: '2026-12-01T18:00:00Z',
        can: { manage: true, vote: false, addOption: false },
        options: [option(), option({ id: 'o2', title: 'Robot kol', taskId: 't9' })],
      }),
    );
    expect(screen.getByRole('link', { name: 'Robot kol: görevi aç' })).toHaveAttribute(
      'href',
      '/my-teams/airlab/tasks/t9',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Drone: göreve çevir' }));
    const drawer = within(await screen.findByRole('dialog', { name: 'Göreve çevir' }));
    fireEvent.change(drawer.getByRole('textbox', { name: 'Son tarih' }), {
      target: { value: '15.12.2026 23:59' },
    });
    api.optionToTask.mockResolvedValue(task({ id: 't10', status: 'draft' }));
    await userEvent.click(drawer.getByRole('button', { name: 'Taslak görev aç' }));
    await waitFor(() =>
      expect(api.optionToTask).toHaveBeenCalledWith(
        'airlab',
        'p1',
        'o1',
        '2026-12-15T20:59:00.000Z',
      ),
    );
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/my-teams/airlab/tasks/t10'));
  });

  it('brings an archived poll back; it takes no vote meanwhile', async () => {
    await open(
      poll({
        archivedAt: '2026-12-01T18:00:00Z',
        can: { manage: true, vote: false, addOption: false },
      }),
    );
    expect(screen.getByText('Arşivde')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Ayarlar' })).not.toBeInTheDocument();
    api.restorePoll.mockResolvedValue(poll({ can: MANAGER }));
    api.getPoll.mockResolvedValue(poll({ can: MANAGER }));
    await userEvent.click(screen.getByRole('button', { name: 'Arşivden çıkar' }));
    expect(await screen.findByRole('button', { name: 'Ayarlar' })).toBeInTheDocument();
  });
});
