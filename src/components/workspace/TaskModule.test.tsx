import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { TaskDrawer } from '@/components/workspace/TaskForms';
import { ProblemError } from '@/lib/api/core';
import { learningApi } from '@/lib/api/workspace-learning';
import { workspacesApi, type Task } from '@/lib/api/workspaces';
import { course } from '@/test/team-learning';
import { summaryFor, task } from '@/test/team-tasks';

jest.mock('@/lib/api/workspaces', () => ({
  ...jest.requireActual('@/lib/api/workspaces'),
  workspacesApi: { updateTask: jest.fn() },
}));
jest.mock('@/lib/api/workspace-learning', () => ({ learningApi: { courses: jest.fn() } }));

const update = workspacesApi.updateTask as jest.Mock;
const courses = learningApi.courses as jest.Mock;

beforeEach(() => {
  jest.clearAllMocks();
  update.mockResolvedValue(task());
});

async function open(row: Task) {
  render(
    <TaskDrawer
      open
      onClose={jest.fn()}
      summary={summaryFor('leader')}
      roster={[]}
      task={row}
      onSaved={jest.fn()}
    />,
  );
  return within(await screen.findByRole('dialog', { name: 'Görevi düzenle' }));
}

it('links a published task to a module, and takes it off', async () => {
  courses.mockResolvedValue([course()]);
  const drawer = await open(task({ moduleId: 'm2' }));
  const select = await drawer.findByLabelText('Modül (isteğe bağlı)');
  await waitFor(() => expect(within(select).getByText('RNN')).toBeInTheDocument());
  expect(select).toHaveValue('m2');
  fireEvent.change(select, { target: { value: 'm3' } });
  await userEvent.click(drawer.getByRole('button', { name: 'Kaydet' }));
  await waitFor(() =>
    expect(update).toHaveBeenLastCalledWith(
      'airlab',
      't1',
      expect.objectContaining({ moduleId: 'm3' }),
    ),
  );
  fireEvent.change(select, { target: { value: '' } });
  await userEvent.click(drawer.getByRole('button', { name: 'Kaydet' }));
  await waitFor(() =>
    expect(update).toHaveBeenLastCalledWith(
      'airlab',
      't1',
      expect.objectContaining({ moduleId: null }),
    ),
  );
});

it('asks and sends nothing about modules with a core without courses', async () => {
  courses.mockRejectedValue(new ProblemError(404, 'Not Found'));
  const drawer = await open(task());
  await waitFor(() => expect(courses).toHaveBeenCalled());
  expect(drawer.queryByLabelText('Modül (isteğe bağlı)')).not.toBeInTheDocument();
  await userEvent.click(drawer.getByRole('button', { name: 'Kaydet' }));
  await waitFor(() => expect(update).toHaveBeenCalled());
  expect(update.mock.calls[0][2]).not.toHaveProperty('moduleId');
});
