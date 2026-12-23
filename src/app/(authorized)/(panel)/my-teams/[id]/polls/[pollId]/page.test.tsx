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

  it('asks before the tab closes while a vote is on its way', async () => {
    const closing = () => {
      const event = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    };
    await open(poll());
    expect(closing()).toBe(false);
    const answer = held<Poll>();
    api.vote.mockReturnValue(answer.promise);
    await userEvent.click(idea('Drone').getByRole('button', { name: 'Destek' }));
    expect(closing()).toBe(true);
    await act(async () => answer.give(applyVote(poll(), 'o1', 1)));
    expect(closing()).toBe(false);
  });

  it('chooses one with a button of its own, and takes it back', async () => {
    await open(choice('single'));
    expect(screen.getByRole('button', { name: 'Salı: oyumu geri al' })).toBeInTheDocument();
    expect(screen.queryByRole('radio')).not.toBeInTheDocument();
    let read = choice('single');
    api.vote.mockImplementation(async (_team, _poll, id, value) => {
      read = applyVote(read, id, value);
      return read;
    });
    await userEvent.click(screen.getByRole('button', { name: 'Perşembe: oy ver' }));
    expect(api.vote).toHaveBeenLastCalledWith('airlab', 'p1', 'o2', 1);
    expect(screen.getAllByText('Bunu seçtin')).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Salı: oy ver' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Perşembe: oyumu geri al' }));
    await waitFor(() => expect(api.vote).toHaveBeenLastCalledWith('airlab', 'p1', 'o2', null));
    expect(screen.queryByText('Bunu seçtin')).not.toBeInTheDocument();
  });

  it('chooses several', async () => {
    await open(choice('multi'));
    api.vote.mockImplementation(async (_team, _poll, id, value) =>
      applyVote(choice('multi'), id, value),
    );
    await userEvent.click(screen.getByRole('checkbox', { name: 'Perşembe' }));
    expect(screen.getByRole('checkbox', { name: 'Salı' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Perşembe' })).toBeChecked();
    expect(screen.queryByRole('button', { name: /oyumu geri al/ })).not.toBeInTheDocument();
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
  // Once after the refusal, once after it was added
  await waitFor(() => expect(api.getPoll).toHaveBeenCalledTimes(3));
});

describe('an idea whose answer was lost', () => {
  const landed = poll({
    options: [...poll().options, option({ id: 'o3', title: 'Roket', result: null })],
  });

  async function addRocket() {
    await open(poll());
    await userEvent.click(screen.getByRole('button', { name: 'Fikir ekle' }));
    const drawer = within(await screen.findByRole('dialog', { name: 'Fikir ekle' }));
    fireEvent.change(drawer.getByLabelText('Başlık'), { target: { value: 'Roket ' } });
    api.addPollOption.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    return drawer;
  }

  it('is taken as added when core has it', async () => {
    const drawer = await addRocket();
    api.getPoll.mockResolvedValue(landed);
    await userEvent.click(drawer.getByRole('button', { name: 'Ekle' }));
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Fikir ekle' })).not.toBeInTheDocument(),
    );
    expect(screen.getByRole('heading', { name: 'Roket' })).toBeInTheDocument();
    expect(api.addPollOption).toHaveBeenCalledTimes(1);
  });

  it('is looked for before it is sent again', async () => {
    const drawer = await addRocket();
    api.getPoll.mockRejectedValue(new TypeError('Failed to fetch'));
    await userEvent.click(drawer.getByRole('button', { name: 'Ekle' }));
    expect(await drawer.findByRole('alert')).toHaveTextContent('Sunucuya ulaşılamadı');
    api.getPoll.mockResolvedValue(landed);
    await userEvent.click(drawer.getByRole('button', { name: 'Ekle' }));
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Fikir ekle' })).not.toBeInTheDocument(),
    );
    expect(api.addPollOption).toHaveBeenCalledTimes(1);
  });

  it('is sent again when core does not have it', async () => {
    const drawer = await addRocket();
    await userEvent.click(drawer.getByRole('button', { name: 'Ekle' }));
    expect(await drawer.findByRole('alert')).toBeInTheDocument();
    api.addPollOption.mockResolvedValue(landed);
    await userEvent.click(drawer.getByRole('button', { name: 'Ekle' }));
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Fikir ekle' })).not.toBeInTheDocument(),
    );
    expect(api.addPollOption).toHaveBeenCalledTimes(2);
  });
});

describe('a manager', () => {
  beforeEach(() => workspace('leader'));

  const CLOSED = {
    status: 'closed' as const,
    closedAt: '2026-12-02T09:00:00Z',
    can: { manage: true, vote: false, addOption: false },
  };

  async function closeWith(text: string, cause: unknown, read: Poll) {
    await open(poll({ can: MANAGER }));
    await userEvent.click(screen.getByRole('button', { name: 'Oylamayı kapat' }));
    const dialog = within(await screen.findByRole('alertdialog'));
    fireEvent.change(dialog.getByLabelText('Karar (isteğe bağlı)'), { target: { value: text } });
    api.closePoll.mockRejectedValue(cause);
    api.getPoll.mockResolvedValue(read);
    await userEvent.click(dialog.getByRole('button', { name: 'Oylamayı kapat' }));
  }
  const alreadyClosed = new ProblemError(409, 'Conflict', { code: 'poll_closed' });

  it('keeps the decision typed for a poll that closed meanwhile, to be saved on its own', async () => {
    await closeWith(
      'Drone yapılacak',
      alreadyClosed,
      poll({ ...CLOSED, outcome: 'Kol yapılacak' }),
    );
    const drawer = within(await screen.findByRole('dialog', { name: 'Karar' }));
    expect(drawer.getByLabelText('Karar metni')).toHaveValue('Drone yapılacak');
    expect(drawer.getByText(/Kararın henüz kaydedilmedi/)).toBeInTheDocument();
    expect(drawer.getByText('Kol yapılacak')).toBeInTheDocument();
    const saved = poll({ ...CLOSED, outcome: 'Drone yapılacak' });
    api.updatePoll.mockResolvedValue(saved);
    await userEvent.click(drawer.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() =>
      expect(api.updatePoll).toHaveBeenCalledWith('airlab', 'p1', { outcome: 'Drone yapılacak' }),
    );
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Karar' })).not.toBeInTheDocument(),
    );
    expect(screen.getByText('Drone yapılacak')).toBeInTheDocument();
  });

  it('asks before that decision is dropped', async () => {
    await closeWith('Drone yapılacak', alreadyClosed, poll(CLOSED));
    await screen.findByRole('dialog', { name: 'Karar' });
    await userEvent.keyboard('{Escape}');
    expect(await screen.findByText('Kaydedilmemiş değişiklikler silinsin mi?')).toBeInTheDocument();
  });

  it('takes its own close whose answer was lost as done', async () => {
    await closeWith(
      'Drone yapılacak',
      new TypeError('Failed to fetch'),
      poll({ ...CLOSED, outcome: 'Drone yapılacak' }),
    );
    expect(await screen.findByRole('button', { name: 'Kararı düzenle' })).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    expect(screen.queryByRole('dialog', { name: 'Karar' })).not.toBeInTheDocument();
  });

  it('reads the poll again when an option could not be taken out', async () => {
    await open(poll({ can: MANAGER }));
    await userEvent.click(screen.getByRole('button', { name: 'Drone: eylemler' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Kaldır' }));
    const dialog = within(await screen.findByRole('alertdialog'));
    api.removePollOption.mockRejectedValue(new TypeError('Failed to fetch'));
    api.getPoll.mockResolvedValue(poll({ can: MANAGER, options: [poll().options[1]] }));
    await userEvent.click(dialog.getByRole('button', { name: 'Kaldır' }));
    expect(await dialog.findByRole('alert')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText('Drone')).not.toBeInTheDocument());
  });

  it.each([
    ['opens the task whose answer was lost', new TypeError('Failed to fetch')],
    [
      'links to the task somebody else made',
      new ProblemError(409, 'Conflict', { code: 'option_has_task' }),
    ],
  ])('%s', async (_, cause) => {
    await open(poll({ ...CLOSED, options: [option()] }));
    await userEvent.click(screen.getByRole('button', { name: 'Drone: göreve çevir' }));
    const drawer = within(await screen.findByRole('dialog', { name: 'Göreve çevir' }));
    fireEvent.change(drawer.getByRole('textbox', { name: 'Son tarih' }), {
      target: { value: '15.12.2026 23:59' },
    });
    api.optionToTask.mockRejectedValue(cause);
    api.getPoll.mockResolvedValue(poll({ ...CLOSED, options: [option({ taskId: 't10' })] }));
    await userEvent.click(drawer.getByRole('button', { name: 'Taslak görev aç' }));
    if (cause instanceof ProblemError) {
      expect(await drawer.findByRole('alert')).toHaveTextContent('zaten görevi var');
      expect(
        await screen.findByRole('link', { name: 'Drone: görevi aç', hidden: true }),
      ).toHaveAttribute('href', '/my-teams/airlab/tasks/t10');
      expect(mockPush).not.toHaveBeenCalled();
    } else {
      await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/my-teams/airlab/tasks/t10'));
    }
  });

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
