import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import LearningPage from '@/app/(authorized)/(panel)/my-teams/[id]/learning/page';
import { useTeamWorkspace } from '@/components/workspace/TeamWorkspace';
import { ProblemError } from '@/lib/api/core';
import { learningApi } from '@/lib/api/workspace-learning';
import type { WorkspaceRole } from '@/lib/api/workspaces';
import { course } from '@/test/team-learning';
import { summaryFor, TEAM } from '@/test/team-tasks';

const mockPush = jest.fn();
jest.mock('next/navigation', () => ({
  useParams: () => ({ id: 'airlab' }),
  usePathname: () => '/my-teams/airlab/learning',
  useRouter: () => ({ push: mockPush, replace: jest.fn() }),
}));
jest.mock('@/components/workspace/TeamWorkspace', () => ({
  ...jest.requireActual('@/components/workspace/TeamWorkspace'),
  useTeamWorkspace: jest.fn(),
}));
jest.mock('@/lib/api/workspace-learning', () => ({
  learningApi: { courses: jest.fn(), createCourse: jest.fn() },
}));

const api = learningApi as jest.Mocked<typeof learningApi>;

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

beforeEach(() => jest.clearAllMocks());

it('shows each course with how far the reader is', async () => {
  workspace('member');
  api.courses.mockResolvedValue([
    course(),
    course({ id: 'c2', title: 'ROS', scope: ['cv'], can: {}, completed: 0 }),
  ]);
  render(<LearningPage />);
  expect(await screen.findByRole('link', { name: 'Derin öğrenme' })).toHaveAttribute(
    'href',
    '/my-teams/airlab/learning/c1',
  );
  expect(screen.getByText('Bütün ekip · 3 modül')).toBeInTheDocument();
  expect(screen.getByText('CV · 3 modül')).toBeInTheDocument();
  // Only of the course that is for them
  const bars = screen.getAllByRole('progressbar');
  expect(bars).toHaveLength(1);
  expect(bars[0]).toHaveAttribute('aria-valuenow', '33');
  expect(screen.getByText('1 / 3 modül')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Kurs ekle' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /Arşiv/ })).not.toBeInTheDocument();
});

it('keeps the archived courses in their own view', async () => {
  workspace('leader');
  api.courses.mockResolvedValue([
    course(),
    course({ id: 'c2', title: 'Eski kurs', archivedAt: '2026-12-01T10:00:00Z' }),
  ]);
  render(<LearningPage />);
  await screen.findByRole('link', { name: 'Derin öğrenme' });
  expect(api.courses).toHaveBeenCalledWith('airlab', true);
  expect(screen.queryByRole('link', { name: 'Eski kurs' })).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: /Arşiv/ }));
  expect(screen.getByRole('link', { name: 'Eski kurs' })).toBeInTheDocument();
});

async function fillNew(title: string) {
  await userEvent.click(screen.getAllByRole('button', { name: 'Kurs ekle' })[0]);
  const drawer = within(await screen.findByRole('dialog', { name: 'Kurs ekle' }));
  fireEvent.change(drawer.getByLabelText('Başlık'), { target: { value: title } });
  return drawer;
}

it('lets a manager add one, and opens it', async () => {
  workspace('leader');
  api.courses.mockResolvedValue([]);
  api.createCourse.mockResolvedValue(course({ id: 'yeni' }));
  render(<LearningPage />);
  expect(await screen.findByText('Kurs yok')).toBeInTheDocument();
  const drawer = await fillNew('Derin öğrenme');
  await userEvent.click(drawer.getByLabelText('CV'));
  await userEvent.click(drawer.getByRole('button', { name: 'Ekle' }));
  await waitFor(() =>
    expect(api.createCourse).toHaveBeenCalledWith('airlab', {
      title: 'Derin öğrenme',
      summary: '',
      scope: ['cv'],
    }),
  );
  await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/my-teams/airlab/learning/yeni'));
});

it('does not add one twice when the answer was lost', async () => {
  workspace('leader');
  api.courses.mockResolvedValue([course({ id: 'c0' })]);
  api.createCourse.mockRejectedValueOnce(new TypeError('Failed to fetch'));
  render(<LearningPage />);
  await screen.findByRole('link', { name: 'Derin öğrenme' });
  // The same title is there already: that one is not taken for the new
  const drawer = await fillNew('Derin öğrenme');
  api.courses.mockResolvedValue([course({ id: 'c0' }), course({ id: 'yeni' })]);
  await userEvent.click(drawer.getByRole('button', { name: 'Ekle' }));
  await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/my-teams/airlab/learning/yeni'));
  expect(api.createCourse).toHaveBeenCalledTimes(1);
});

it('says learning is not there where core answers 404, and what failed otherwise', async () => {
  workspace('member');
  api.courses.mockRejectedValue(new ProblemError(404, 'Not Found'));
  const view = render(<LearningPage />);
  expect(await screen.findByText('Öğrenme henüz açık değil')).toBeInTheDocument();
  view.unmount();
  api.courses.mockRejectedValue(new ProblemError(503, 'x', { code: 'directory_unavailable' }));
  render(<LearningPage />);
  expect(await screen.findByText(/Ekip bilgisi şu an okunamıyor/)).toBeInTheDocument();
});
