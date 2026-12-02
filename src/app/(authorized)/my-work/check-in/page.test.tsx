import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import CheckInPage from '@/app/(authorized)/my-work/check-in/page';
import { ProblemError } from '@/lib/api/core';
import { workspacesApi } from '@/lib/api/workspaces';

let mockSearch = 'code=482913';
jest.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(mockSearch),
}));
jest.mock('@/lib/api/workspaces', () => ({
  ...jest.requireActual('@/lib/api/workspaces'),
  workspacesApi: { checkIn: jest.fn() },
}));

const api = workspacesApi as jest.Mocked<typeof workspacesApi>;
const TEAM = {
  id: 'airlab',
  code: 'AIRLAB',
  path: '/UYELER/ARGE/AIRLAB',
  displayName: { tr: 'AIR LAB' },
};

beforeEach(() => {
  jest.clearAllMocks();
  mockSearch = 'code=482913';
});

it('checks the signed-in person in with one tap, sending nothing on opening', async () => {
  const user = userEvent.setup();
  api.checkIn.mockResolvedValue({
    meeting: { id: 'm1', title: 'Haftalık toplantı', startsAt: '', endsAt: '', team: TEAM },
    status: 'present',
    markedAt: '2026-12-02T15:04:00Z',
    already: false,
  });
  render(<CheckInPage />);
  expect(screen.getByText('482 913')).toBeInTheDocument();
  expect(api.checkIn).not.toHaveBeenCalled();
  await user.click(screen.getByRole('button', { name: 'Katıldım' }));
  expect(api.checkIn).toHaveBeenCalledWith({ code: '482913', via: 'qr' });
  expect(await screen.findByText('Var · 18:04')).toBeInTheDocument();
  expect(screen.getByText('AIR LAB · Haftalık toplantı')).toBeInTheDocument();
});

it('leaves the field to type the screen’s code when the QR’s code went stale', async () => {
  const user = userEvent.setup();
  api.checkIn.mockRejectedValue(new ProblemError(422, 'x', { code: 'code_expired' }));
  render(<CheckInPage />);
  await user.click(screen.getByRole('button', { name: 'Katıldım' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Kodun süresi geçti');
  expect(screen.getByRole('textbox', { name: 'Yoklama kodu' })).toBeInTheDocument();
});

it('asks for the code when the address carries none', () => {
  mockSearch = '';
  render(<CheckInPage />);
  expect(screen.getByRole('textbox', { name: 'Yoklama kodu' })).toBeInTheDocument();
});
