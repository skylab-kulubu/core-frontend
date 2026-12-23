import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { CompetitionStaff } from '@/components/scheduling/CompetitionStaff';
import { ProblemError } from '@/lib/api/core';
import {
  competitionsApi,
  type Competition,
  type CompetitionStaff as Staff,
} from '@/lib/api/competitions';

jest.mock('@/lib/api/competitions', () => ({
  ...jest.requireActual('@/lib/api/competitions'),
  competitionsApi: {
    staff: jest.fn(),
    grantStaff: jest.fn(),
    revokeStaff: jest.fn(),
    staffCandidates: jest.fn(),
  },
}));

const api = competitionsApi as jest.Mocked<typeof competitionsApi>;

const competition = (values: Partial<Competition> = {}): Competition => ({
  id: 'c1',
  eventId: 'e1',
  ownerTeam: 'AGC',
  name: 'Hafta 4',
  description: '',
  entrantMode: 'individual',
  status: 'running',
  stages: [],
  createdAt: '',
  updatedAt: '',
  can: { publish: true, assignStaff: true, archive: true },
  ...values,
});
const row = (values: Partial<Staff> = {}): Staff => ({
  userId: 'u2',
  name: 'Ada Lovelace',
  grantedAt: '2026-10-01T10:00:00Z',
  grantedByName: 'Leyla Lider',
  expiresAt: '2026-11-02T18:00:00Z',
  status: 'active',
  ...values,
});
const onChanged = jest.fn();
const show = (of = competition()) =>
  render(<CompetitionStaff competition={of} onChanged={onChanged} />);
const itemOf = async (name: string) => (await screen.findByText(name)).closest('li') as HTMLElement;

describe('CompetitionStaff', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    onChanged.mockResolvedValue(undefined);
    api.staff.mockResolvedValue([row()]);
  });

  it('says who assigned each one, when, and when the right ends', async () => {
    show();
    const item = await itemOf('Ada Lovelace');
    expect(item).toHaveTextContent('Leyla Lider atadı, 1 Eki 2026 · bitiş 2 Kas 2026');
    expect(item).not.toHaveTextContent('Süresi doldu');
  });

  it('says of an Event without a date that the right has no end', async () => {
    api.staff.mockResolvedValue([row({ expiresAt: undefined })]);
    show();
    expect(await itemOf('Ada Lovelace')).toHaveTextContent('bitiş tarihi yok');
  });

  it('marks whose right ended, who left the club, and whose membership could not be read', async () => {
    api.staff.mockResolvedValue([
      row({ userId: 'u2', name: 'Biten Örnek', status: 'expired' }),
      row({ userId: 'u3', name: 'Ayrılan Örnek', status: 'not_member' }),
      row({ userId: 'u4', name: 'Belirsiz Örnek', status: 'unknown' }),
    ]);
    show();
    expect(await itemOf('Biten Örnek')).toHaveTextContent(/Süresi doldu.*bitti 2 Kas 2026/);
    expect(await itemOf('Ayrılan Örnek')).toHaveTextContent('Kulüp üyesi değil');
    expect(await itemOf('Belirsiz Örnek')).toHaveTextContent('Üyeliği okunamadı');
  });

  it('is a list without buttons to its own staff, and nothing when empty', async () => {
    const theirs = competition({ can: { publish: true, assignStaff: false, archive: false } });
    const { unmount } = show(theirs);
    await itemOf('Ada Lovelace');
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    unmount();
    api.staff.mockResolvedValue([]);
    const { container } = show(theirs);
    await waitFor(() => expect(api.staff).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(container).toBeEmptyDOMElement());
  });

  it('takes nobody new into a cancelled one, and still takes back', async () => {
    show(competition({ status: 'cancelled' }));
    expect(
      await screen.findByRole('button', { name: 'Ada Lovelace: görevden al' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Görevli ekle' })).not.toBeInTheDocument();
  });

  it('finds a Member by name from three letters on and asks before giving the right', async () => {
    api.staff.mockResolvedValue([]);
    api.staffCandidates.mockResolvedValue([
      { userId: 'u5', name: 'Grace Hopper', email: 'g***@std.yildiz.edu.tr', staff: false },
    ]);
    api.grantStaff.mockResolvedValue(row({ userId: 'u5', name: 'Grace Hopper' }));
    const user = userEvent.setup();
    show();
    expect(await screen.findByText('Görevli yok')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Görevli ekle' }));
    const drawer = await screen.findByRole('dialog', { name: 'Görevli ekle' });
    await user.type(within(drawer).getByRole('searchbox'), 'gr');
    expect(within(drawer).getByText('En az 3 karakter yaz')).toBeInTheDocument();
    expect(api.staffCandidates).not.toHaveBeenCalled();
    await user.type(within(drawer).getByRole('searchbox'), 'ace');
    const found = await within(drawer).findByRole('button', { name: /Grace Hopper/ });
    expect(within(drawer).getByText('g***@std.yildiz.edu.tr')).toBeInTheDocument();
    await user.click(found);
    const ask = await screen.findByRole('alertdialog', { name: 'Grace Hopper görevli olsun mu?' });
    expect(api.grantStaff).not.toHaveBeenCalled();
    await user.click(within(ask).getByRole('button', { name: 'Görevli yap' }));
    await waitFor(() => expect(api.grantStaff).toHaveBeenCalledWith('c1', 'u5'));
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Görevli ekle' })).not.toBeInTheDocument(),
    );
    expect(api.staff).toHaveBeenCalledTimes(2);
    expect(onChanged).toHaveBeenCalled();
  });

  it.each([
    [true, 'Yetkisi etkinlikten 30 gün sonra biter.'],
    [false, 'Etkinliğin tarihi yok; yetkisi sen geri alana kadar sürer.'],
    [
      undefined,
      'Yetkisi etkinlikten 30 gün sonra biter; etkinliğin tarihi yoksa sen geri alana kadar sürer.',
    ],
  ])('says before giving the right when it ends (Event dated: %s)', async (eventDated, words) => {
    api.staffCandidates.mockResolvedValue([{ userId: 'u5', name: 'Grace Hopper', staff: false }]);
    const user = userEvent.setup();
    render(
      <CompetitionStaff
        competition={competition()}
        eventDated={eventDated}
        onChanged={onChanged}
      />,
    );
    await user.click(await screen.findByRole('button', { name: 'Görevli ekle' }));
    const drawer = await screen.findByRole('dialog', { name: 'Görevli ekle' });
    await user.type(within(drawer).getByRole('searchbox'), 'grace');
    await user.click(await within(drawer).findByRole('button', { name: /Grace Hopper/ }));
    expect(
      await screen.findByText((text) =>
        text.endsWith(`Etkinliğin geri kalanını göremez. ${words}`),
      ),
    ).toBeInTheDocument();
  });

  it('does not ask about who is staff already', async () => {
    api.staffCandidates.mockResolvedValue([{ userId: 'u2', name: 'Ada Lovelace', staff: true }]);
    const user = userEvent.setup();
    show();
    await user.click(await screen.findByRole('button', { name: 'Görevli ekle' }));
    const drawer = await screen.findByRole('dialog', { name: 'Görevli ekle' });
    await user.type(within(drawer).getByRole('searchbox'), 'ada');
    await user.click(await within(drawer).findByRole('button', { name: /Ada Lovelace/ }));
    expect(within(drawer).getByRole('alert')).toHaveTextContent('Ada Lovelace zaten görevli.');
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  });

  it.each([
    [
      new ProblemError(429, 'Too Many Requests', {
        code: 'staff_search_rate_limited',
        fields: { retryAfterSeconds: 20 },
      }),
      /^Çok fazla arama yapıldı; 20 saniye sonra dene/,
    ],
    [
      new ProblemError(503, 'Service Unavailable', { code: 'directory_unavailable' }),
      'Üyeler şu an okunamıyor; biraz sonra tekrar dene.',
    ],
  ])('says why the search failed (%#)', async (problem, words) => {
    api.staffCandidates.mockRejectedValue(problem);
    const user = userEvent.setup();
    show();
    await user.click(await screen.findByRole('button', { name: 'Görevli ekle' }));
    const drawer = await screen.findByRole('dialog', { name: 'Görevli ekle' });
    await user.type(within(drawer).getByRole('searchbox'), 'ada');
    expect(await within(drawer).findByRole('alert')).toHaveTextContent(words);
  });

  it.each([
    ['staff_expired', {}, 'Etkinlik biteli 30 günü geçti; artık görevli eklenemez.'],
    [
      'competition_invalid',
      { fields: { reason: 'staff_no_account' } },
      'Bu kişi henüz giriş yapmamış; bir kez giriş yapınca görevli olabilir.',
    ],
  ])('keeps the question open with the reason of a refusal (%s)', async (code, more, words) => {
    api.staffCandidates.mockResolvedValue([{ userId: 'u5', name: 'Grace Hopper', staff: false }]);
    api.grantStaff.mockRejectedValue(new ProblemError(409, 'Refused', { code, ...more }));
    const user = userEvent.setup();
    show();
    await user.click(await screen.findByRole('button', { name: 'Görevli ekle' }));
    const drawer = await screen.findByRole('dialog', { name: 'Görevli ekle' });
    await user.type(within(drawer).getByRole('searchbox'), 'grace');
    await user.click(await within(drawer).findByRole('button', { name: /Grace Hopper/ }));
    const ask = await screen.findByRole('alertdialog');
    await user.click(within(ask).getByRole('button', { name: 'Görevli yap' }));
    expect(await within(ask).findByRole('alert')).toHaveTextContent(words);
  });

  it.each([null, 'staff_not_found'])('asks, then takes back (%s)', async (code) => {
    if (code) api.revokeStaff.mockRejectedValue(new ProblemError(404, 'Not Found', { code }));
    else api.revokeStaff.mockResolvedValue(undefined);
    const user = userEvent.setup();
    show();
    await user.click(await screen.findByRole('button', { name: 'Ada Lovelace: görevden al' }));
    const ask = await screen.findByRole('alertdialog', {
      name: 'Ada Lovelace görevden alınsın mı?',
    });
    expect(api.revokeStaff).not.toHaveBeenCalled();
    api.staff.mockResolvedValue([]);
    await user.click(within(ask).getByRole('button', { name: 'Görevden al' }));
    await waitFor(() => expect(api.revokeStaff).toHaveBeenCalledWith('c1', 'u2'));
    expect(await screen.findByText('Görevli yok')).toBeInTheDocument();
  });

  it('offers to read a list again that could not be read', async () => {
    api.staff.mockRejectedValueOnce(new ProblemError(500, 'Error', {}));
    const user = userEvent.setup();
    show();
    await user.click(await screen.findByRole('button', { name: 'Tekrar dene' }));
    expect(await itemOf('Ada Lovelace')).toBeInTheDocument();
  });
});
