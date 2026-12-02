import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { ScopePicker, SeriesDrawer } from '@/components/workspace/MeetingForms';
import { workspacesApi, type WorkspaceSummary } from '@/lib/api/workspaces';

jest.mock('@/lib/api/workspaces', () => ({
  ...jest.requireActual('@/lib/api/workspaces'),
  workspacesApi: { createSeries: jest.fn(), updateSeries: jest.fn() },
}));

const api = workspacesApi as jest.Mocked<typeof workspacesApi>;

function summary(manage: boolean): WorkspaceSummary {
  return {
    team: { id: 'airlab', code: 'AIRLAB', path: '/UYELER/ARGE/AIRLAB' },
    role: manage ? 'leader' : 'subteam_leader',
    can: { read: true, manage, manageSome: true },
    subTeams: [
      { id: 'cv', code: 'CV', path: '/UYELER/ARGE/AIRLAB/CV', canManage: true },
      { id: 'rl', code: 'RL', path: '/UYELER/ARGE/AIRLAB/RL', canManage: manage },
    ],
    settings: { lateAfterMinutes: 10, absenceNoticeExcused: true },
  };
}

beforeEach(() => jest.clearAllMocks());

it('offers a Sub-team’s Leader only their Sub-teams, not the whole Team', () => {
  render(<ScopePicker summary={summary(false)} value={['cv']} onChange={jest.fn()} />);
  expect(screen.queryByRole('checkbox', { name: 'Bütün ekip' })).not.toBeInTheDocument();
  expect(screen.getByRole('checkbox', { name: 'CV' })).toBeChecked();
  expect(screen.queryByRole('checkbox', { name: 'RL' })).not.toBeInTheDocument();
});

it('opens a weekly series for the whole Team by default', async () => {
  const user = userEvent.setup();
  const onSaved = jest.fn();
  api.createSeries.mockResolvedValue({} as never);
  render(<SeriesDrawer open onClose={jest.fn()} summary={summary(true)} onSaved={onSaved} />);
  await user.selectOptions(screen.getByRole('combobox', { name: 'Gün' }), 'Perşembe');
  await user.clear(screen.getByLabelText('Yer'));
  await user.type(screen.getByLabelText('Yer'), 'B-201');
  await user.click(screen.getByRole('button', { name: 'Kaydet' }));
  expect(api.createSeries).toHaveBeenCalledWith('airlab', {
    title: 'Haftalık toplantı',
    weekday: 4,
    startTime: '18:00',
    durationMinutes: 90,
    location: 'B-201',
    onlineUrl: '',
    leadersIncluded: true,
    scope: [],
  });
  expect(onSaved).toHaveBeenCalled();
});
