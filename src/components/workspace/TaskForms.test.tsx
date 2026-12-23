import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { TaskDrawer } from '@/components/workspace/TaskForms';
import { identityApi } from '@/lib/api/identity';
import { workspacesApi, type Task } from '@/lib/api/workspaces';
import { summaryFor, task } from '@/test/team-tasks';

jest.mock('@/lib/api/identity', () => ({ identityApi: { members: jest.fn() } }));
jest.mock('@/lib/api/workspaces', () => ({
  ...jest.requireActual('@/lib/api/workspaces'),
  workspacesApi: { updateTask: jest.fn() },
}));

const members = identityApi.members as jest.Mock;
const update = workspacesApi.updateTask as jest.Mock;
const SUMMARY = summaryFor('leader');
// Ada sits in CV and in RL; the Team's roster names CV alone
const ROSTER = [
  { id: 'u1', name: 'Ada Ateş', subTeams: ['cv'] },
  { id: 'u2', name: 'Berk Koç', subTeams: ['cv'] },
];
const ADA = { id: 'u1', firstName: 'Ada', lastName: 'Ateş', email: '' };
const BERK = { id: 'u2', firstName: 'Berk', lastName: 'Koç', email: '' };

function open(over: Partial<Task> = {}) {
  update.mockResolvedValue(task({ status: 'draft' }));
  render(
    <TaskDrawer
      open
      onClose={jest.fn()}
      summary={SUMMARY}
      roster={ROSTER}
      task={task({
        status: 'draft',
        scope: ['cv'],
        people: ['u1', 'u2'],
        dueAt: '2099-12-08T20:59:00Z',
        ...over,
      })}
      onSaved={jest.fn()}
    />,
  );
}

const sent = () => update.mock.calls[0][2];

beforeEach(() => jest.resetAllMocks());

it('keeps a person of two Sub-teams when the task moves to their other one', async () => {
  members.mockImplementation(async (id: string) => (id === 'cv' ? [ADA, BERK] : [ADA]));
  open();
  await waitFor(() => expect(members).toHaveBeenCalledWith('rl'));
  fireEvent.click(screen.getByLabelText('RL'));
  fireEvent.click(screen.getByLabelText('CV'));
  await waitFor(() => expect(screen.queryByLabelText('Berk Koç')).not.toBeInTheDocument());
  expect(screen.getByLabelText('Ada Ateş')).toBeChecked();
  expect(screen.getByText(/^1 kişi seçildi/)).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Taslak olarak kaydet' }));
  await waitFor(() => expect(update).toHaveBeenCalled());
  expect(sent()).toMatchObject({ scope: ['rl'], people: ['u1'] });
});

it('brings back who a narrower scope hid, also after another name was ticked', async () => {
  members.mockImplementation(async (id: string) => (id === 'cv' ? [ADA, BERK] : [ADA]));
  open();
  await waitFor(() => expect(members).toHaveBeenCalledWith('rl'));
  fireEvent.click(screen.getByLabelText('RL'));
  fireEvent.click(screen.getByLabelText('CV'));
  await waitFor(() => expect(screen.queryByLabelText('Berk Koç')).not.toBeInTheDocument());
  fireEvent.click(screen.getByLabelText('Ada Ateş'));
  expect(screen.getByText(/^0 kişi seçildi/)).toBeInTheDocument();
  fireEvent.click(screen.getByLabelText('CV'));
  expect(screen.getByLabelText('Berk Koç')).toBeChecked();
  expect(screen.getByLabelText('Ada Ateş')).not.toBeChecked();
});

it('shows who is named but not in the roster, to be taken out', async () => {
  members.mockImplementation(async (id: string) => (id === 'cv' ? [ADA, BERK] : [ADA]));
  open({ scope: [], people: ['u1', 'u9'] });
  const gone = screen.getByLabelText('Üye listesinde olmayan kişi');
  expect(gone).toBeChecked();
  await userEvent.click(gone);
  expect(screen.queryByLabelText('Üye listesinde olmayan kişi')).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Taslak olarak kaydet' }));
  await waitFor(() => expect(update).toHaveBeenCalled());
  expect(sent()).toMatchObject({ scope: [], people: ['u1'] });
});

it('drops nobody when a Sub-team could not be read, and shows who is named; core checks them', async () => {
  members.mockRejectedValue(new Error('unavailable'));
  open();
  fireEvent.click(screen.getByLabelText('RL'));
  fireEvent.click(screen.getByLabelText('CV'));
  expect(screen.getByLabelText('Ada Ateş')).toBeChecked();
  expect(screen.getByLabelText('Berk Koç')).toBeChecked();
  await userEvent.click(screen.getByRole('button', { name: 'Taslak olarak kaydet' }));
  await waitFor(() => expect(update).toHaveBeenCalled());
  expect(sent()).toMatchObject({ scope: ['rl'], people: ['u1', 'u2'] });
});
