import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { StaffedCompetitions } from '@/components/scheduling/StaffedCompetitions';
import { competitionsApi } from '@/lib/api/competitions';
import { ProblemError, coreFetch } from '@/lib/api/core';

jest.mock('@/lib/api/core', () => ({
  ...jest.requireActual('@/lib/api/core'),
  coreFetch: jest.fn(),
}));
const fetchMock = coreFetch as jest.Mock;

const staffed = {
  competition: { id: 'c1', name: 'Hafta 4', status: 'running' },
  event: { id: 'e1', name: 'AGC Gecesi', startDate: '2026-10-03T15:00:00Z' },
  grantedAt: '2026-10-01T10:00:00Z',
};

describe('StaffedCompetitions', () => {
  beforeEach(() => fetchMock.mockReset());

  it('opens each on its own page, not in its Event', async () => {
    fetchMock.mockResolvedValue([staffed]);
    render(<StaffedCompetitions />);
    const link = await screen.findByRole('link', { name: /Hafta 4/ });
    expect(link).toHaveAttribute('href', '/events/competitions/c1');
    expect(screen.getByText('AGC Gecesi · 3 Eki 2026')).toBeInTheDocument();
    expect(screen.getByText('Sürüyor')).toBeInTheDocument();
  });

  it('shows nothing to whom has none', async () => {
    fetchMock.mockResolvedValue([]);
    const { container } = render(<StaffedCompetitions />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });

  it('says a failed read, and reads again', async () => {
    fetchMock.mockRejectedValueOnce(new ProblemError(500, 'Error', {}));
    fetchMock.mockResolvedValue([staffed]);
    const user = userEvent.setup();
    render(<StaffedCompetitions />);
    await user.click(await screen.findByRole('button', { name: 'Tekrar dene' }));
    expect(await screen.findByRole('link', { name: /Hafta 4/ })).toBeInTheDocument();
  });

  it.each([400, 404])('takes an older core without staff (%d) for none', async (status) => {
    fetchMock.mockRejectedValue(new ProblemError(status, 'x', {}));
    await expect(competitionsApi.mineStaff()).resolves.toEqual([]);
  });
});
