import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { MembershipStrip } from '@/components/layout/MembershipStrip';
import {
  REMINDER_ASK_GAP_MS,
  useMembershipReminder,
} from '@/components/layout/use-membership-reminder';
import { capabilitiesApi } from '@/lib/api/capabilities';
import { ProblemError } from '@/lib/api/core';
import { membershipsApi } from '@/lib/api/memberships';
import { reminderFrom } from '@/lib/own-membership';
import { RETURN_REFRESH_MIN_MS } from '@/lib/use-refresh-on-return';

jest.mock('@/lib/api/capabilities', () => ({ capabilitiesApi: { get: jest.fn() } }));
jest.mock('@/lib/api/memberships', () => ({ membershipsApi: { mine: jest.fn() } }));
const mine = membershipsApi.mine as jest.Mock;

const UNPAID = {
  status: 'not_member',
  year: {
    label: '2026–2027',
    startsOn: '2026-09-01',
    endsOn: '2027-08-31',
    feeKurus: 2000,
    paymentNote: 'Kulüp odasında elden\nya da havaleyle.',
  },
  reminder: true,
  past: [],
};
const PAID = {
  ...UNPAID,
  status: 'member',
  reminder: false,
  payment: { amountKurus: 2000, method: 'cash', receivedOn: '2026-10-03' },
};
const TEXT = '2026–2027 üyeliğin yok.';

function Chrome({ pathname = '/dashboard' }: { pathname?: string }) {
  return <MembershipStrip reminder={useMembershipReminder(pathname)} pathname={pathname} />;
}
const later = (ms: number) => jest.spyOn(Date, 'now').mockReturnValue(Date.now() + ms);

beforeEach(() => {
  jest.restoreAllMocks();
  mine.mockReset();
  // The key is there on every core with the route, false for who records nobody
  (capabilitiesApi.get as jest.Mock).mockResolvedValue({ can: { 'membership.read': false } });
});

describe('MembershipStrip', () => {
  it('says the year and the fee once, with how to pay, and cannot be closed', async () => {
    mine.mockResolvedValue(UNPAID);
    const user = userEvent.setup();
    const { container } = render(<Chrome />);
    const region = container.querySelector('[aria-live="polite"]')!;
    // There from the start, empty: a reader announces what is added to it
    expect(region).toBeEmptyDOMElement();
    expect(await screen.findByText(TEXT)).toBeInTheDocument();
    expect(region).toHaveTextContent('2026–2027 üyeliğin yok. Yıllık ücret 20 TL.');
    // One live region alone
    expect(within(region as HTMLElement).queryByRole('status')).toBeNull();
    expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual([
      'Nasıl ödenir',
    ]);
    await user.click(screen.getByRole('button', { name: 'Nasıl ödenir' }));
    const box = await screen.findByRole('dialog', { name: 'Nasıl ödenir' });
    expect(box).toHaveTextContent('2026–2027 yılı ücreti: 20 TL');
    expect(box).toHaveTextContent('Kulüp odasında elden ya da havaleyle.');
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByRole('button', { name: 'Nasıl ödenir' })).toHaveFocus();
  });

  it('has no button when the club wrote nothing', async () => {
    mine.mockResolvedValue({ ...UNPAID, year: { ...UNPAID.year, paymentNote: undefined } });
    render(<Chrome />);
    expect(await screen.findByText(TEXT)).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('goes once the payment is recorded, and does not ask again after that', async () => {
    mine.mockResolvedValue(UNPAID);
    const { rerender } = render(<Chrome />);
    await screen.findByText(TEXT);
    // The next page right away: not asked again
    rerender(<Chrome pathname="/events" />);
    await act(async () => {});
    expect(mine).toHaveBeenCalledTimes(1);

    mine.mockResolvedValue(PAID);
    later(REMINDER_ASK_GAP_MS);
    rerender(<Chrome pathname="/news" />);
    await waitFor(() => expect(screen.queryByText(TEXT)).toBeNull());
    expect(mine).toHaveBeenCalledTimes(2);
    later(REMINDER_ASK_GAP_MS * 10);
    rerender(<Chrome pathname="/users" />);
    act(() => void window.dispatchEvent(new Event('focus')));
    await act(async () => {});
    expect(mine).toHaveBeenCalledTimes(2);
  });

  it('says nothing while core does not answer, and asks again on coming back', async () => {
    mine.mockRejectedValue(new ProblemError(503, 'Service Unavailable'));
    const { container } = render(<Chrome />);
    await waitFor(() => expect(mine).toHaveBeenCalledTimes(1));
    await act(async () => {});
    expect(container).toHaveTextContent('');
    mine.mockResolvedValue(UNPAID);
    later(RETURN_REFRESH_MIN_MS);
    act(() => void window.dispatchEvent(new Event('focus')));
    expect(await screen.findByText(TEXT)).toBeInTheDocument();
  });

  it('stops asking once core says the memberships are off', async () => {
    mine.mockRejectedValue(new ProblemError(404, 'Not Found'));
    const { rerender } = render(<Chrome />);
    await waitFor(() => expect(mine).toHaveBeenCalledTimes(1));
    await act(async () => {});
    later(REMINDER_ASK_GAP_MS * 10);
    rerender(<Chrome pathname="/events" />);
    await act(async () => {});
    expect(mine).toHaveBeenCalledTimes(1);
  });

  it('asks an older core nothing', async () => {
    (capabilitiesApi.get as jest.Mock).mockResolvedValue({ can: { 'group.read': true } });
    render(<Chrome />);
    await act(async () => {});
    expect(mine).not.toHaveBeenCalled();
  });
});

describe('reminderFrom', () => {
  const year = (over: object) => ({ ...UNPAID, year: { ...UNPAID.year, ...over } });
  it.each([
    ['a member', PAID],
    ['somebody in no team', { ...UNPAID, reminder: false }],
    ['no year', { status: 'no_year', reminder: false, past: [] }],
    ['a payment beside "not a member"', { ...UNPAID, payment: PAID.payment }],
    ['no year with a reminder', { ...UNPAID, year: undefined }],
    ['no fee', year({ feeKurus: 0 })],
    ['a fee that is no number', year({ feeKurus: '2000' })],
    ['no label', year({ label: ' ' })],
    ['a note that is no text', year({ paymentNote: { tr: 'x' } })],
    ['a list', []],
    ['nothing', null],
  ])('reminds of nothing for %s', (_, answer) => {
    expect(reminderFrom(answer)).toBeNull();
  });
});
