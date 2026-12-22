import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import CheckInPage from '@/app/(authorized)/(panel)/my-work/check-in/page';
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

it.each([
  [new ProblemError(409, 'x', { code: 'meeting_closed' }), 'Bu toplantının yoklaması kapandı.'],
  [
    new ProblemError(403, 'x', { code: 'not_in_scope' }),
    'Bu toplantı senin ekibinin ya da alt ekibinin değil.',
  ],
  [
    new ProblemError(429, 'x', { code: 'rate_limited', fields: { retryAfterSeconds: 300 } }),
    'Çok fazla yanlış kod. 5 dakika sonra yeniden dene.',
  ],
])('says why the QR’s code was refused (%#)', async (problem, text) => {
  const user = userEvent.setup();
  api.checkIn.mockRejectedValue(problem);
  render(<CheckInPage />);
  await user.click(screen.getByRole('button', { name: 'Katıldım' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(text);
});

it('lets the person pick the meeting when the QR’s code is open at two', async () => {
  const user = userEvent.setup();
  const options = [
    { id: 'm1', title: 'Haftalık toplantı', startsAt: '', endsAt: '', team: TEAM },
    { id: 'm9', title: 'CV okuma', startsAt: '', endsAt: '', team: TEAM },
  ];
  api.checkIn
    .mockRejectedValueOnce(new ProblemError(409, 'x', { code: 'ambiguous', fields: { options } }))
    .mockResolvedValueOnce({
      meeting: options[1],
      status: 'present',
      markedAt: '2026-12-02T15:04:00Z',
      already: false,
    });
  render(<CheckInPage />);
  await user.click(screen.getByRole('button', { name: 'Katıldım' }));
  await user.click(await screen.findByRole('button', { name: 'AIR LAB · CV okuma' }));
  expect(api.checkIn).toHaveBeenLastCalledWith({ code: '482913', via: 'qr', meetingId: 'm9' });
  expect(await screen.findByText('AIR LAB · CV okuma')).toBeInTheDocument();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

it('drops the QR’s refusal once a typed code goes through', async () => {
  const user = userEvent.setup();
  api.checkIn
    .mockRejectedValueOnce(new ProblemError(422, 'x', { code: 'code_expired' }))
    .mockResolvedValueOnce({
      meeting: { id: 'm1', title: 'Haftalık toplantı', startsAt: '', endsAt: '', team: TEAM },
      status: 'late',
      markedAt: '2026-12-02T15:14:00Z',
      already: false,
    });
  render(<CheckInPage />);
  await user.click(screen.getByRole('button', { name: 'Katıldım' }));
  await user.type(await screen.findByRole('textbox', { name: 'Yoklama kodu' }), '552-108');
  await user.click(screen.getByRole('button', { name: 'Katıldım' }));
  expect(api.checkIn).toHaveBeenLastCalledWith({ code: '552108', via: 'code' });
  expect(await screen.findByText('Geç · 18:14')).toBeInTheDocument();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});
