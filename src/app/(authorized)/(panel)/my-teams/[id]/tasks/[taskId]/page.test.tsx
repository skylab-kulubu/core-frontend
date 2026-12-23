import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import TaskPage from '@/app/(authorized)/(panel)/my-teams/[id]/tasks/[taskId]/page';
import { useTeamWorkspace } from '@/components/workspace/TeamWorkspace';
import { ProblemError } from '@/lib/api/core';
import { capabilitiesApi } from '@/lib/api/capabilities';
import { mediaApi } from '@/lib/api/media';
import { workspacesApi, type WorkspaceRole } from '@/lib/api/workspaces';
import {
  TEAM,
  assignment,
  counts,
  detail,
  line,
  submission,
  summaryFor,
  task,
} from '@/test/team-tasks';

const mockReplace = jest.fn();
jest.mock('next/navigation', () => ({
  useParams: () => ({ id: 'airlab', taskId: 't1' }),
  usePathname: () => '/my-teams/airlab/tasks/t1',
  useRouter: () => ({ push: jest.fn(), replace: mockReplace }),
}));
jest.mock('@/lib/api/capabilities', () => ({ capabilitiesApi: { get: jest.fn() } }));
jest.mock('@/components/workspace/TeamWorkspace', () => ({
  ...jest.requireActual('@/components/workspace/TeamWorkspace'),
  useTeamWorkspace: jest.fn(),
}));
jest.mock('@/components/workspace/team-roster', () => ({
  ...jest.requireActual('@/components/workspace/team-roster'),
  useSubTeamsOf: () => null,
  useTeamRoster: () => [
    { id: 'u1', name: 'Ege Kurt', subTeams: ['cv'] },
    { id: 'u2', name: 'Elif Tan', subTeams: ['rl'] },
  ],
}));
jest.mock('@/lib/api/media', () => ({ mediaApi: { upload: jest.fn() } }));
jest.mock('@/lib/api/workspaces', () => ({
  ...jest.requireActual('@/lib/api/workspaces'),
  workspacesApi: {
    getTask: jest.fn(),
    assignments: jest.fn(),
    assignment: jest.fn(),
    review: jest.fn(),
    updateAssignment: jest.fn(),
    extendTask: jest.fn(),
    publishTask: jest.fn(),
    archiveTask: jest.fn(),
    restoreTask: jest.fn(),
    submit: jest.fn(),
    comments: jest.fn(),
    addComment: jest.fn(),
    fileLink: jest.fn(),
  },
}));

const api = workspacesApi as jest.Mocked<typeof workspacesApi>;
const upload = mediaApi.upload as jest.Mock;

function workspace(role: WorkspaceRole | null) {
  (useTeamWorkspace as jest.Mock).mockReturnValue(
    role
      ? {
          teamId: 'airlab',
          team: { ...TEAM, role },
          summary: summaryFor(role),
          summaryFailed: false,
          groupPages: role === 'leader',
          reload: jest.fn(),
        }
      : null,
  );
}

// The clock: Wednesday 2 December 2026, noon in Istanbul
beforeAll(() => {
  jest.useFakeTimers({ now: new Date('2026-12-02T09:00:00Z'), advanceTimers: true });
});
afterAll(() => jest.useRealTimers());
beforeEach(() => {
  jest.clearAllMocks();
  api.comments.mockResolvedValue([]);
});

const LINES = [
  line({
    userId: 'u1',
    firstName: 'Ege',
    lastName: 'Kurt',
    status: 'submitted',
    state: 'submitted',
    versions: 2,
    submittedAt: '2026-12-02T08:40:00Z',
    // Stored before the task's due moved later: no longer an extension
    extendedDueAt: '2026-12-05T20:59:00Z',
  }),
  line({
    userId: 'u2',
    firstName: 'Elif',
    lastName: 'Tan',
    status: 'accepted',
    state: 'accepted',
    versions: 1,
    score: 9,
    submittedAt: '2026-12-01T08:40:00Z',
  }),
  line({
    userId: 'u3',
    firstName: 'Kaan',
    lastName: 'Öztürk',
    state: 'assigned',
    extendedDueAt: '2026-12-12T20:59:00Z',
    dueAt: '2026-12-12T20:59:00Z',
    canReview: false,
  }),
];

function leaderTask(over = {}) {
  return task({ counts: counts({ submitted: 1, accepted: 1, assigned: 1 }), ...over });
}

it('shows a Leader the task, its table and its commands', async () => {
  workspace('leader');
  api.getTask.mockResolvedValue(leaderTask());
  api.assignments.mockResolvedValue(LINES);
  render(<TaskPage />);
  expect(await screen.findByText('Ege Kurt')).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'Hafta 9: CNN' })).toBeInTheDocument();
  expect(
    screen.getByText(/Son tarih Salı 8 Aralık 2026 23:59 · kapanış yok · teslim: dosya · 10 puan/),
  ).toBeInTheDocument();
  for (const name of ['Teslim etmeyenlere ek süre', 'Düzenle', 'Arşivle', 'Yenile']) {
    expect(screen.getByRole('button', { name })).toBeInTheDocument();
  }
  expect(screen.getByText('Teslim edildi')).toBeInTheDocument();
  expect(screen.getByText('Kabul · 9')).toBeInTheDocument();
  // The Sub-team from the roster; an extension only past the task's due
  expect(screen.getByText('CV')).toBeInTheDocument();
  expect(screen.getByText('ek süre 12 Aralık 23:59')).toBeInTheDocument();
  expect(screen.queryByText(/ek süre 5 Aralık/)).not.toBeInTheDocument();
  // A row the reader does not review has no menu
  expect(screen.getByRole('button', { name: 'Ege Kurt: eylemler' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Kaan Öztürk: eylemler' })).not.toBeInTheDocument();
});

it('says when the table could not be read, with a way to read it again', async () => {
  workspace('leader');
  api.getTask.mockResolvedValue(leaderTask());
  api.assignments
    .mockRejectedValueOnce(
      new ProblemError(503, 'Service Unavailable', { code: 'directory_unavailable' }),
    )
    .mockResolvedValue(LINES);
  render(<TaskPage />);
  expect(
    await screen.findByText('Ekip bilgisi şu an okunamıyor. Biraz sonra yeniden dene.'),
  ).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Tekrar dene' }));
  expect(await screen.findByText('Ege Kurt')).toBeInTheDocument();
});

it('opens a submission beside the table and accepts its last version with a score', async () => {
  workspace('leader');
  api.getTask.mockResolvedValue(leaderTask());
  api.assignments.mockResolvedValue(LINES);
  api.assignment.mockResolvedValue(
    detail({
      ...LINES[0],
      submissions: [
        submission({ id: 's2', version: 2, links: ['https://github.com/ornek/cnn'] }),
        submission({ id: 's1', version: 1 }),
      ],
      can: { review: true, comment: true },
    }),
  );
  api.review.mockResolvedValue(detail({ ...LINES[0], status: 'accepted', state: 'accepted' }));
  api.fileLink.mockResolvedValue({
    url: 'https://api.example/v1/media/m1/content?token=t',
    expiresAt: new Date(Date.now() + 300_000).toISOString(),
  });
  const view = { opener: {}, location: { href: '' }, close: jest.fn() };
  const open = jest.spyOn(window, 'open').mockReturnValue(view as unknown as Window);
  render(<TaskPage />);
  await userEvent.click(await screen.findByRole('button', { name: 'Ege Kurt: Teslim edildi' }));
  const panel = await screen.findByRole('dialog', { name: 'Teslim · Ege Kurt' });
  expect(await within(panel).findByText(/2\. sürüm/)).toBeInTheDocument();
  expect(within(panel).getByText('Önceki sürümler (1)')).toBeInTheDocument();
  expect(within(panel).getByRole('link', { name: 'github.com/ornek/cnn' })).toBeInTheDocument();

  await userEvent.click(within(panel).getAllByRole('button', { name: 'cnn-rapor.pdf: aç' })[0]);
  await waitFor(() => expect(api.fileLink).toHaveBeenCalledWith('airlab', 't1', 'u1', 'm1'));
  expect(view.location.href).toBe('https://api.example/v1/media/m1/content?token=t');

  // Blocked: said, with the file's address to open by hand
  open.mockReturnValue(null);
  await userEvent.click(within(panel).getAllByRole('button', { name: 'cnn-rapor.pdf: aç' })[0]);
  expect(await screen.findByText('Sekme açılamadı.')).toBeInTheDocument();
  expect(open).toHaveBeenCalledTimes(2);
  await userEvent.click(screen.getByRole('button', { name: 'Dosyayı aç' }));
  expect(open).toHaveBeenLastCalledWith(
    'https://api.example/v1/media/m1/content?token=t',
    '_blank',
    'noopener,noreferrer',
  );
  // Not taken, the offer leaves with the link's own time
  await waitFor(() => expect(screen.queryByText('Sekme açılamadı.')).not.toBeInTheDocument());
  await userEvent.click(within(panel).getAllByRole('button', { name: 'cnn-rapor.pdf: aç' })[0]);
  expect(await screen.findByText('Sekme açılamadı.')).toBeInTheDocument();
  act(() => jest.advanceTimersByTime(300_000));
  await waitFor(() => expect(screen.queryByText('Sekme açılamadı.')).not.toBeInTheDocument());

  await userEvent.type(within(panel).getByRole('spinbutton'), '9');
  await userEvent.type(within(panel).getByLabelText('Yorum'), 'Güzel');
  await userEvent.click(within(panel).getByRole('button', { name: 'Kabul et' }));
  await waitFor(() =>
    expect(api.review).toHaveBeenCalledWith('airlab', 't1', 'u1', {
      version: 2,
      decision: 'accept',
      comment: 'Güzel',
      score: 9,
    }),
  );
  open.mockRestore();
});

it('sends the reviewer to the new version when one came meanwhile (409 submission_changed)', async () => {
  workspace('leader');
  api.getTask.mockResolvedValue(leaderTask());
  api.assignments.mockResolvedValue(LINES);
  api.assignment
    .mockResolvedValueOnce(
      detail({ ...LINES[0], submissions: [submission({ version: 1 })], can: { review: true } }),
    )
    .mockResolvedValue(
      detail({
        ...LINES[0],
        submissions: [submission({ id: 's2', version: 2 }), submission({ version: 1 })],
        can: { review: true },
      }),
    );
  api.review.mockRejectedValue(new ProblemError(409, 'Conflict', { code: 'submission_changed' }));
  render(<TaskPage />);
  await userEvent.click(await screen.findByRole('button', { name: 'Ege Kurt: Teslim edildi' }));
  const panel = await screen.findByRole('dialog', { name: 'Teslim · Ege Kurt' });
  await within(panel).findByText(/1\. sürüm/);
  await userEvent.type(within(panel).getByLabelText('Yorum'), 'Eğriyi ekle');
  await userEvent.click(within(panel).getByRole('button', { name: 'Düzeltme iste' }));
  expect(await within(panel).findByRole('alert')).toHaveTextContent('yeni bir sürüm geldi');
  expect(await within(panel).findByText('2. sürüm geldi')).toBeInTheDocument();
  expect(api.review).toHaveBeenCalledWith('airlab', 't1', 'u1', {
    version: 1,
    decision: 'return',
    comment: 'Eğriyi ekle',
    score: null,
  });
  // Not reviewed unseen: the reviewer turns to the new version first; the typing stays
  expect(within(panel).getByRole('button', { name: 'Düzeltme iste' })).toBeDisabled();
  expect(within(panel).getByLabelText('Yorum')).toHaveValue('Eğriyi ekle');
  api.review.mockResolvedValue(detail({ ...LINES[0], status: 'returned', state: 'returned' }));
  await userEvent.click(within(panel).getByRole('button', { name: 'Son sürümü değerlendir' }));
  await userEvent.click(within(panel).getByRole('button', { name: 'Düzeltme iste' }));
  await waitFor(() =>
    expect(api.review).toHaveBeenLastCalledWith('airlab', 't1', 'u1', {
      version: 2,
      decision: 'return',
      comment: 'Eğriyi ekle',
      score: null,
    }),
  );
});

it('does not review a version the scan’s reading brought in unseen', async () => {
  workspace('leader');
  api.getTask.mockResolvedValue(leaderTask());
  api.assignments.mockResolvedValue(LINES);
  const scanning = submission({
    version: 1,
    files: [
      { mediaId: 'm1', name: 'odev.zip', type: 'application/zip', size: 10, scan: 'pending' },
    ],
  });
  api.assignment
    .mockResolvedValueOnce(detail({ ...LINES[0], submissions: [scanning], can: { review: true } }))
    .mockResolvedValue(
      detail({
        ...LINES[0],
        submissions: [submission({ id: 's2', version: 2 }), scanning],
        can: { review: true },
      }),
    );
  render(<TaskPage />);
  await userEvent.click(await screen.findByRole('button', { name: 'Ege Kurt: Teslim edildi' }));
  const panel = await screen.findByRole('dialog', { name: 'Teslim · Ege Kurt' });
  await within(panel).findByText(/1\. sürüm/);
  await userEvent.type(within(panel).getByRole('spinbutton'), '8');
  // The scan is read again every ten seconds; this reading brings a second version
  await act(async () => {
    jest.advanceTimersByTime(10_000);
  });
  expect(await within(panel).findByText('2. sürüm geldi')).toBeInTheDocument();
  expect(within(panel).getByRole('button', { name: 'Kabul et' })).toBeDisabled();
  expect(within(panel).getByRole('spinbutton')).toHaveValue(8);
  expect(api.review).not.toHaveBeenCalled();
});

it('asks before leaving a review typed in the side panel', async () => {
  workspace('leader');
  api.getTask.mockResolvedValue(leaderTask());
  api.assignments.mockResolvedValue(LINES);
  api.assignment.mockResolvedValue(
    detail({ ...LINES[0], submissions: [submission()], can: { review: true, comment: true } }),
  );
  render(<TaskPage />);
  await userEvent.click(await screen.findByRole('button', { name: 'Ege Kurt: Teslim edildi' }));
  const panel = await screen.findByRole('dialog', { name: 'Teslim · Ege Kurt' });
  await userEvent.type(await within(panel).findByLabelText('Yorum'), 'Güzel');
  await userEvent.click(within(panel).getByRole('button', { name: 'Sonraki' }));
  expect(await screen.findByText('Kaydedilmemiş değişiklikler silinsin mi?')).toBeInTheDocument();
  // Still on the same person until the question is answered
  expect(
    screen.getByRole('dialog', { name: 'Teslim · Ege Kurt', hidden: true }),
  ).toBeInTheDocument();
  expect(api.assignment).toHaveBeenCalledTimes(1);
});

it('asks for a new due when returning a person whose close has passed', async () => {
  workspace('leader');
  const closed = { closeAt: '2026-12-01T20:59:00Z', dueAt: '2026-11-30T20:59:00Z' };
  api.getTask.mockResolvedValue(leaderTask({ ...closed, maxScore: null }));
  api.assignments.mockResolvedValue([LINES[0]]);
  api.assignment.mockResolvedValue(
    detail({ ...LINES[0], ...closed, submissions: [submission()], can: { review: true } }),
  );
  api.review.mockResolvedValue(detail({ ...LINES[0], status: 'returned', state: 'returned' }));
  render(<TaskPage />);
  await userEvent.click(await screen.findByRole('button', { name: 'Ege Kurt: Teslim edildi' }));
  const panel = await screen.findByRole('dialog', { name: 'Teslim · Ege Kurt' });
  expect(await within(panel).findByText(/Kapanış geçti/)).toBeInTheDocument();
  await userEvent.click(within(panel).getByRole('button', { name: 'Düzeltme iste' }));
  expect(await within(panel).findByRole('alert')).toHaveTextContent(
    'Kapanış geçti: yeniden teslim için yeni son tarih ver.',
  );
  expect(api.review).not.toHaveBeenCalled();
  await userEvent.type(within(panel).getByLabelText('Yeni son tarih'), '06.12.2026 23:59');
  await userEvent.click(within(panel).getByRole('button', { name: 'Düzeltme iste' }));
  await waitFor(() =>
    expect(api.review).toHaveBeenCalledWith('airlab', 't1', 'u1', {
      version: 1,
      decision: 'return',
      dueAt: '2026-12-06T20:59:00.000Z',
    }),
  );
});

it('gives everyone who has not submitted more time at once', async () => {
  workspace('leader');
  api.getTask.mockResolvedValue(leaderTask());
  api.assignments.mockResolvedValue(LINES);
  api.extendTask.mockResolvedValue({ updated: 3, dueAt: '2026-12-12T20:59:00Z' });
  render(<TaskPage />);
  await userEvent.click(await screen.findByRole('button', { name: 'Teslim etmeyenlere ek süre' }));
  const drawer = await screen.findByRole('dialog', { name: 'Teslim etmeyenlere ek süre' });
  await userEvent.type(within(drawer).getByLabelText('Yeni son tarih'), '07.12.2026 23:59');
  await userEvent.click(within(drawer).getByRole('button', { name: 'Ek süre ver' }));
  expect(await within(drawer).findByRole('alert')).toHaveTextContent(
    'Yeni son tarih görevin son tarihinden sonra olmalı.',
  );
  await userEvent.clear(within(drawer).getByLabelText('Yeni son tarih'));
  await userEvent.type(within(drawer).getByLabelText('Yeni son tarih'), '12.12.2026 23:59');
  await userEvent.click(within(drawer).getByRole('button', { name: 'Ek süre ver' }));
  await waitFor(() =>
    expect(api.extendTask).toHaveBeenCalledWith('airlab', 't1', '2026-12-12T20:59:00.000Z'),
  );
  expect(await screen.findByText('3 kişiye ek süre verildi')).toBeInTheDocument();
});

it('excuses one person from the row’s menu, after asking', async () => {
  workspace('leader');
  api.getTask.mockResolvedValue(leaderTask());
  api.assignments.mockResolvedValue(LINES);
  api.updateAssignment.mockResolvedValue(detail());
  render(<TaskPage />);
  await userEvent.click(await screen.findByRole('button', { name: 'Ege Kurt: eylemler' }));
  await userEvent.click(await screen.findByRole('menuitem', { name: 'Muaf tut' }));
  const question = await screen.findByRole('alertdialog');
  expect(question).toHaveTextContent('puanı ve değerlendirmesi silinir');
  await userEvent.click(within(question).getByRole('button', { name: 'Muaf tut' }));
  await waitFor(() =>
    expect(api.updateAssignment).toHaveBeenCalledWith('airlab', 't1', 'u1', { excused: true }),
  );
});

it('gives a Sub-team’s Leader their people’s rows and no task commands', async () => {
  workspace('subteam_leader');
  api.getTask.mockResolvedValue(
    leaderTask({ can: { manage: false, review: true, readAssignments: true } }),
  );
  api.assignments.mockResolvedValue([LINES[0]]);
  render(<TaskPage />);
  expect(await screen.findByText('Ege Kurt')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Ege Kurt: eylemler' })).toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: 'Teslim etmeyenlere ek süre' }),
  ).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Düzenle' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Arşivle' })).not.toBeInTheDocument();
});

it('lets DK read everything and write nothing', async () => {
  workspace('reader');
  api.getTask.mockResolvedValue(leaderTask({ can: { readAssignments: true } }));
  api.assignments.mockResolvedValue(LINES.map((row) => ({ ...row, canReview: false })));
  api.assignment.mockResolvedValue(
    detail({ ...LINES[0], canReview: false, submissions: [submission()], can: {} }),
  );
  render(<TaskPage />);
  expect(await screen.findByText('Ege Kurt')).toBeInTheDocument();
  const commands = screen.getByRole('group', { name: 'Görev komutları' });
  expect(
    within(commands)
      .getAllByRole('button')
      .map((b) => b.textContent),
  ).toEqual(['Yenile']);
  expect(screen.queryByRole('button', { name: /: eylemler$/ })).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Ege Kurt: Teslim edildi' }));
  const panel = await screen.findByRole('dialog', { name: 'Teslim · Ege Kurt' });
  expect(
    await within(panel).findByRole('button', { name: 'cnn-rapor.pdf: aç' }),
  ).toBeInTheDocument();
  expect(within(panel).queryByRole('button', { name: 'Kabul et' })).not.toBeInTheDocument();
  expect(within(panel).queryByRole('button', { name: 'Gönder' })).not.toBeInTheDocument();
});

describe('a member', () => {
  function memberTask(over = {}) {
    return task({
      can: { self: true },
      counts: counts({ assigned: 18 }),
      mine: assignment({ canSubmit: true }),
      ...over,
    });
  }

  it('uploads files, leaves out a bare notebook and submits', async () => {
    workspace('member');
    api.getTask.mockResolvedValue(memberTask());
    api.assignment.mockResolvedValue(
      detail({ can: { submit: true, comment: true }, canSubmit: true }),
    );
    upload.mockResolvedValue({ id: 'm9' });
    api.submit.mockResolvedValue(
      detail({
        status: 'submitted',
        state: 'submitted',
        submissions: [
          submission({
            files: [
              {
                mediaId: 'm9',
                name: 'odev.zip',
                type: 'application/zip',
                size: 10,
                scan: 'pending',
              },
            ],
          }),
        ],
        can: { comment: true },
      }),
    );
    const { container } = render(<TaskPage />);
    expect(await screen.findByRole('heading', { name: 'Teslimim' })).toBeInTheDocument();
    // A member reads no table and no commands
    expect(screen.queryByRole('group', { name: 'Görev komutları' })).not.toBeInTheDocument();
    expect(api.assignments).not.toHaveBeenCalled();
    const input = await waitFor(() => {
      const found = container.querySelector<HTMLInputElement>('input[type="file"]');
      if (!found) throw new Error('no file input');
      return found;
    });
    await userEvent.upload(
      input,
      [new File(['{}'], 'odev.ipynb'), new File(['zip'], 'odev.zip', { type: 'application/zip' })],
      { applyAccept: false },
    );
    expect(await screen.findByText("Notebook'u (.ipynb) ZIP içinde gönder.")).toBeInTheDocument();
    await waitFor(() => expect(upload).toHaveBeenCalledTimes(1));
    expect(upload).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'odev.zip' }),
      'team_submission',
    );
    await userEvent.type(screen.getByLabelText('Not'), 'Notebook ZIP içinde');
    await userEvent.click(screen.getByRole('button', { name: 'Teslim et' }));
    await waitFor(() =>
      expect(api.submit).toHaveBeenCalledWith('airlab', 't1', {
        files: ['m9'],
        text: 'Notebook ZIP içinde',
      }),
    );
    expect(await screen.findByText(/taranıyor/)).toBeInTheDocument();
  });

  it('says why a ZIP was refused', async () => {
    workspace('member');
    api.getTask.mockResolvedValue(memberTask());
    api.assignment.mockResolvedValue(detail({ can: { submit: true }, canSubmit: true }));
    upload.mockRejectedValue(
      new ProblemError(415, 'Unsupported Media Type', { code: 'media_type_not_allowed' }),
    );
    const { container } = render(<TaskPage />);
    await screen.findByRole('heading', { name: 'Teslimim' });
    const input = await waitFor(() => {
      const found = container.querySelector<HTMLInputElement>('input[type="file"]');
      if (!found) throw new Error('no file input');
      return found;
    });
    await userEvent.upload(input, new File(['x'], 'bozuk.zip', { type: 'application/zip' }));
    expect(
      await screen.findByText('ZIP açılamadı. Dosyayı yeniden sıkıştırıp yükle.'),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Teslim et' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('En az bir dosya yükle.');
    expect(api.submit).not.toHaveBeenCalled();
  });

  it('sends links, checked before they go', async () => {
    workspace('member');
    api.getTask.mockResolvedValue(memberTask({ submissionType: 'link' }));
    api.assignment.mockResolvedValue(detail({ can: { submit: true }, canSubmit: true }));
    api.submit.mockResolvedValue(detail({ status: 'submitted', state: 'submitted' }));
    render(<TaskPage />);
    await userEvent.type(await screen.findByLabelText('Bağlantı 1'), 'github.com/ornek');
    await userEvent.click(screen.getByRole('button', { name: 'Teslim et' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('https:// ile başlamalı');
    await userEvent.clear(screen.getByLabelText('Bağlantı 1'));
    await userEvent.type(screen.getByLabelText('Bağlantı 1'), 'https://github.com/ornek');
    await userEvent.click(screen.getByRole('button', { name: 'Bağlantı ekle' }));
    await userEvent.type(screen.getByLabelText('Bağlantı 2'), 'https://kaggle.com/ornek');
    await userEvent.click(screen.getByRole('button', { name: 'Teslim et' }));
    await waitFor(() =>
      expect(api.submit).toHaveBeenCalledWith('airlab', 't1', {
        links: ['https://github.com/ornek', 'https://kaggle.com/ornek'],
      }),
    );
  });

  it('closes the form once a version is sent, behind "Yeni sürüm gönder"', async () => {
    workspace('member');
    api.getTask.mockResolvedValue(memberTask({ submissionType: 'text' }));
    api.assignment.mockResolvedValue(detail({ can: { submit: true }, canSubmit: true }));
    api.submit.mockResolvedValue(
      detail({
        status: 'submitted',
        state: 'submitted',
        versions: 1,
        canSubmit: true,
        can: { submit: true, comment: true },
        submissions: [submission({ kind: 'text', files: [], text: 'Cevabım' })],
      }),
    );
    render(<TaskPage />);
    await userEvent.type(await screen.findByLabelText('Metin'), 'Cevabım');
    await userEvent.click(screen.getByRole('button', { name: 'Teslim et' }));
    expect(await screen.findByRole('button', { name: 'Yeni sürüm gönder' })).toBeInTheDocument();
    // No form left full: a second press cannot send the same version again
    expect(screen.queryByLabelText('Metin')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /teslim et$/i })).not.toBeInTheDocument();
    expect(api.submit).toHaveBeenCalledTimes(1);
  });

  it('reads the assignment again and closes the form when core refuses the version', async () => {
    workspace('member');
    api.getTask.mockResolvedValue(memberTask({ submissionType: 'text' }));
    api.assignment
      .mockResolvedValueOnce(detail({ can: { submit: true }, canSubmit: true }))
      .mockResolvedValue(
        detail({
          closeAt: '2026-12-02T08:59:00Z',
          canSubmit: false,
          submitRefusal: 'submission_closed',
          can: { submit: false, comment: true },
        }),
      );
    api.submit.mockRejectedValue(new ProblemError(409, 'Conflict', { code: 'submission_closed' }));
    render(<TaskPage />);
    await userEvent.type(await screen.findByLabelText('Metin'), 'Cevabım');
    await userEvent.click(screen.getByRole('button', { name: 'Teslim et' }));
    expect(await screen.findByText('Teslim Bugün 11:59 kapandı.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Teslim et' })).not.toBeInTheDocument();
    expect(api.assignment).toHaveBeenCalledTimes(2);
  });

  it('says "Tamamladım" for a task without content', async () => {
    workspace('member');
    api.getTask.mockResolvedValue(memberTask({ submissionType: 'none', maxScore: null }));
    api.assignment.mockResolvedValue(detail({ can: { submit: true }, canSubmit: true }));
    api.submit.mockResolvedValue(detail({ status: 'submitted', state: 'submitted' }));
    render(<TaskPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Tamamladım' }));
    await waitFor(() => expect(api.submit).toHaveBeenCalledWith('airlab', 't1', {}));
  });

  it('has no submit button past the close, and says why', async () => {
    workspace('member');
    const closed = { closeAt: '2026-12-01T20:59:00Z', dueAt: '2026-11-30T20:59:00Z' };
    api.getTask.mockResolvedValue(memberTask(closed));
    api.assignment.mockResolvedValue(
      detail({
        ...closed,
        state: 'missing',
        canSubmit: false,
        submitRefusal: 'submission_closed',
        can: { submit: false, comment: true },
      }),
    );
    render(<TaskPage />);
    expect(await screen.findByText('Teslim 1 Aralık 23:59 kapandı.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Teslim et' })).not.toBeInTheDocument();
    expect(screen.getByText('Eksik')).toBeInTheDocument();
  });

  it('is told a file the scan threw out, though the assignment reads as sent', async () => {
    workspace('member');
    api.getTask.mockResolvedValue(memberTask());
    api.assignment.mockResolvedValue(
      detail({
        status: 'submitted',
        state: 'submitted',
        versions: 1,
        canSubmit: true,
        can: { submit: true, comment: true },
        submissions: [
          submission({
            files: [
              {
                mediaId: 'm1',
                name: 'odev.zip',
                type: 'application/zip',
                size: 10,
                scan: 'rejected',
              },
            ],
          }),
        ],
      }),
    );
    render(<TaskPage />);
    expect(await screen.findByText('Dosya taramada reddedildi')).toBeInTheDocument();
    expect(screen.getByText('Teslim edildi')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'odev.zip: aç' })).not.toBeInTheDocument();
    // A new version is written only when asked for; it starts without the rejected file
    expect(screen.queryByRole('button', { name: 'Yeniden teslim et' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Yeni sürüm gönder' }));
    expect(screen.getByRole('button', { name: 'Yeniden teslim et' })).toBeInTheDocument();
    expect(screen.queryByText('odev.zip', { selector: 'p' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Vazgeç' }));
    expect(screen.getByRole('button', { name: 'Yeni sürüm gönder' })).toBeInTheDocument();
  });

  it('reads the review and writes under it', async () => {
    workspace('member');
    api.getTask.mockResolvedValue(memberTask());
    api.assignment.mockResolvedValue(
      detail({
        status: 'returned',
        state: 'returned',
        versions: 1,
        canSubmit: true,
        can: { submit: true, comment: true },
        submissions: [submission()],
      }),
    );
    api.comments.mockResolvedValue([
      {
        id: 'c1',
        authorId: 'lead',
        firstName: 'Deneme',
        lastName: 'Lider',
        erased: false,
        body: 'Kayıp eğrisini ekle',
        decision: 'return',
        score: null,
        createdAt: '2026-12-02T07:00:00Z',
      },
    ]);
    api.addComment.mockResolvedValue({
      id: 'c2',
      authorId: 'u1',
      firstName: 'Ege',
      lastName: 'Kurt',
      erased: false,
      body: 'Ekledim',
      decision: null,
      score: null,
      createdAt: '2026-12-02T08:00:00Z',
    });
    render(<TaskPage />);
    expect(await screen.findByText('Kayıp eğrisini ekle')).toBeInTheDocument();
    expect(screen.getByText(/Düzeltme istedi/)).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Yazışmaya yaz'), 'Ekledim');
    await userEvent.click(screen.getByRole('button', { name: 'Gönder' }));
    await waitFor(() =>
      expect(api.addComment).toHaveBeenCalledWith('airlab', 't1', 'u1', 'Ekledim'),
    );
  });
});

it('goes back to the Team’s page when the Team has no workspace (the switch off)', async () => {
  workspace(null);
  (capabilitiesApi.get as jest.Mock).mockResolvedValue({
    workspace: { mode: 'off', teams: [], clubOverview: false },
  });
  render(<TaskPage />);
  await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/my-teams/airlab'));
  expect(api.getTask).not.toHaveBeenCalled();
});

it('leads back to the minutes a task came from', async () => {
  workspace('leader');
  api.getTask.mockResolvedValue(
    task({
      status: 'published',
      can: { manage: true },
      sourceMeeting: { id: 'm1', title: 'Haftalık toplantı', startsAt: '2026-12-01T15:00:00Z' },
    }),
  );
  render(<TaskPage />);
  expect(
    await screen.findByRole('link', { name: 'Haftalık toplantı · Salı 1 Aralık 2026' }),
  ).toHaveAttribute('href', '/my-teams/airlab/meetings/m1/minutes');
});
