import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import MembershipsPage from '@/app/(authorized)/(panel)/memberships/page';
import { capabilitiesApi } from '@/lib/api/capabilities';
import { formatDay, todayInTurkey } from '@/lib/subject-requests';
import {
  clubMembershipsCore,
  dayAt,
  LAST_YEAR,
  ME,
  membership,
  MERT,
  NEXT_YEAR,
  THIS_YEAR,
} from '@/test/club-memberships';
import { sceneTitle } from '@/test/error-scenes';

// The address is the list's state: the page writes history, and this reads it back
const mockListeners = new Set<() => void>();
function mockSubscribe(listener: () => void) {
  mockListeners.add(listener);
  return () => mockListeners.delete(listener);
}
for (const method of ['pushState', 'replaceState'] as const) {
  const original = window.history[method].bind(window.history);
  window.history[method] = (...args: Parameters<History['pushState']>) => {
    original(...args);
    mockListeners.forEach((listener) => listener());
  };
}
jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn() }),
  usePathname: () => '/memberships',
  useSearchParams: () => {
    const { useSyncExternalStore } = jest.requireActual('react') as typeof import('react');
    const text = useSyncExternalStore(
      mockSubscribe,
      () => window.location.search,
      () => '',
    );
    return new URLSearchParams(text);
  },
}));
jest.mock('@/lib/api/capabilities', () => ({ capabilitiesApi: { get: jest.fn() } }));

// jsdom has no PointerEvent; base-ui's Radio sends one on a click
beforeAll(() => {
  if (!('PointerEvent' in window)) {
    Object.defineProperty(window, 'PointerEvent', { value: MouseEvent, configurable: true });
  }
});

const ROLES = {
  yk: {
    'membership.read': true,
    'membership.record': true,
    'membership.manage': true,
    'membership.mail': true,
  },
  recorder: {
    'membership.read': true,
    'membership.record': true,
    'membership.manage': false,
    'membership.mail': true,
  },
  dk: { 'membership.read': true, 'membership.record': false, 'membership.manage': false },
  leader: { 'membership.read': false, 'membership.record': false, 'membership.manage': false },
};
const as = (role: keyof typeof ROLES) =>
  (capabilitiesApi.get as jest.Mock).mockResolvedValue({ can: ROLES[role] });

const drawer = () => screen.findByRole('dialog', { name: 'Üye kaydet' });

async function openDrawer(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('button', { name: 'Üye kaydet' }));
  return drawer();
}

async function pick(user: ReturnType<typeof userEvent.setup>, box: HTMLElement, name: string) {
  await user.type(within(box).getByRole('searchbox', { name: 'Kişi' }), name.slice(0, 4));
  await user.click(await within(box).findByRole('button', { name: new RegExp(name) }));
}

const save = (box: HTMLElement) => within(box).getByRole('button', { name: 'Kaydet' });

beforeEach(() => {
  jest.clearAllMocks();
  window.history.replaceState(null, '', '/memberships');
  as('recorder');
});

describe('Üyelik: recording', () => {
  it('records a person with an account, says so, and takes the next one', async () => {
    const core = clubMembershipsCore();
    const user = userEvent.setup();
    render(<MembershipsPage />);
    const box = await openDrawer(user);
    // One year that has begun: nothing to choose
    expect(within(box).queryByRole('combobox', { name: 'Yıl' })).toBeNull();
    await pick(user, box, 'Ayşe Yılmaz');
    expect(within(box).getByText('a***@example.test')).toBeInTheDocument();
    await user.click(within(box).getByRole('radio', { name: 'Elden' }));
    await user.click(save(box));
    expect(
      await within(box).findByText(
        'Ayşe Yılmaz kaydedildi (2026–2027 yılı) · 20 TL · parayı alan: Elif Kaya',
      ),
    ).toBeVisible();
    expect(within(box).getByRole('status')).toHaveTextContent('Ayşe Yılmaz kaydedildi');
    // The recorder took it today: core fills both in
    expect(core.sent()[0].body).toEqual({ seasonId: 's-now', userId: 'u-ayse', method: 'cash' });
    const search = within(box).getByRole('searchbox', { name: 'Kişi' });
    expect(search).toHaveValue('');
    expect(search).toHaveFocus();
    expect(within(box).getByRole('radio', { name: 'Elden' })).not.toBeChecked();

    await pick(user, box, 'Deniz Er');
    await user.click(within(box).getByRole('radio', { name: 'Havale' }));
    await user.click(save(box));
    expect(await within(box).findByText(/Deniz Er kaydedildi/)).toBeVisible();
    const [first, second] = core.sent();
    expect(second.body).toEqual({ seasonId: 's-now', userId: 'u-deniz', method: 'transfer' });
    expect(second.key).not.toBe(first.key);
    // The list under the drawer has both
    await waitFor(() =>
      expect(
        screen
          .getAllByRole('row', { hidden: true })
          .filter((row) => !within(row).queryByText('Ad')),
      ).toHaveLength(2),
    );
  });

  it('is done from the keyboard alone', async () => {
    const core = clubMembershipsCore();
    const user = userEvent.setup();
    render(<MembershipsPage />);
    (await screen.findByRole('button', { name: 'Üye kaydet' })).focus();
    await user.keyboard('{Enter}');
    const box = await drawer();
    await waitFor(() => expect(within(box).getByRole('searchbox', { name: 'Kişi' })).toHaveFocus());
    await user.keyboard('ayş');
    const row = await within(box).findByRole('button', { name: /Ayşe Yılmaz/ });
    await user.tab();
    expect(row).toHaveFocus();
    await user.keyboard('{Enter}');
    await waitFor(() => expect(within(box).getByRole('radio', { name: 'Elden' })).toHaveFocus());
    await user.keyboard(' ');
    expect(within(box).getByRole('radio', { name: 'Elden' })).toBeChecked();
    for (let i = 0; i < 6 && document.activeElement !== save(box); i += 1) await user.tab();
    expect(save(box)).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(await within(box).findByText(/Ayşe Yılmaz kaydedildi/)).toBeVisible();
    expect(core.rows).toHaveLength(1);
  });

  it('records someone without an account, then sends their mail again', async () => {
    const core = clubMembershipsCore();
    const user = userEvent.setup();
    render(<MembershipsPage />);
    const box = await openDrawer(user);
    await user.type(within(box).getByRole('searchbox', { name: 'Kişi' }), 'Can Tok');
    await user.click(within(box).getByRole('button', { name: 'Hesabı yok' }));
    // What was searched for is their name
    expect(within(box).getByRole('textbox', { name: 'Ad soyad' })).toHaveValue('Can Tok');
    await user.type(within(box).getByRole('textbox', { name: 'E-posta' }), 'can@example.test');
    await user.click(within(box).getByRole('radio', { name: 'Elden' }));
    await user.click(save(box));
    await within(box).findByText(/Can Tok kaydedildi/);
    expect(core.sent()[0].body).toEqual({
      seasonId: 's-now',
      name: 'Can Tok',
      email: 'can@example.test',
      method: 'cash',
    });
    await user.keyboard('{Escape}');
    await user.click(await screen.findByRole('button', { name: 'Can Tok: eylemler' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Postayı yeniden gönder' }));
    const question = await screen.findByRole('alertdialog');
    core.resend = { status: 429, body: { code: 'membership_mail_too_soon' } };
    await user.click(within(question).getByRole('button', { name: 'Gönder' }));
    expect(await within(question).findByRole('alert')).toHaveTextContent('24 saat geçmedi');
    // The mails were turned off since the page opened
    core.resend = { status: 404, body: { code: 'route_not_found' } };
    await user.click(within(question).getByRole('button', { name: 'Gönder' }));
    await waitFor(() =>
      expect(within(question).getByRole('alert')).toHaveTextContent(
        'Posta gönderilemedi: kayıt yok ya da postalar kapalı.',
      ),
    );
    core.resend = { status: 202, body: { id: 'm1' } };
    await user.click(within(question).getByRole('button', { name: 'Gönder' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(
      core.calls.filter((call) => call.path === '/v1/memberships/m1/resend-mail'),
    ).toHaveLength(3);
  });

  it('puts an address of an account on that account in one press', async () => {
    const core = clubMembershipsCore();
    core.accounts['ayse@example.test'] = { id: 'u-ayse', name: 'Ayşe Yılmaz' };
    const user = userEvent.setup();
    render(<MembershipsPage />);
    const box = await openDrawer(user);
    await user.click(within(box).getByRole('button', { name: 'Hesabı yok' }));
    await user.type(within(box).getByRole('textbox', { name: 'Ad soyad' }), 'Ayşe Y');
    await user.type(within(box).getByRole('textbox', { name: 'E-posta' }), 'ayse@example.test');
    await user.click(within(box).getByRole('radio', { name: 'Havale' }));
    await user.click(save(box));
    expect(await within(box).findByRole('alert')).toHaveTextContent(
      'Bu adresin hesabı var: Ayşe Yılmaz',
    );
    expect(core.rows).toHaveLength(0);
    await user.click(within(box).getByRole('button', { name: 'Üyeliği ona işle' }));
    expect(await within(box).findByText(/Ayşe Yılmaz kaydedildi/)).toBeVisible();
    const [first, second] = core.sent();
    expect(second.body).toEqual({ seasonId: 's-now', userId: 'u-ayse', method: 'transfer' });
    expect(second.key).not.toBe(first.key);
    expect(core.rows).toHaveLength(1);
  });

  it('shows the day and the recorder of a member, and writes nothing', async () => {
    const core = clubMembershipsCore();
    core.rows.push(membership({ receivedOn: dayAt(-20) }));
    const user = userEvent.setup();
    render(<MembershipsPage />);
    const box = await openDrawer(user);
    await pick(user, box, 'Ayşe Yılmaz');
    await user.click(within(box).getByRole('radio', { name: 'Elden' }));
    await user.click(save(box));
    const said = await within(box).findByRole('alert');
    expect(said).toHaveTextContent('Ayşe Yılmaz zaten üye');
    expect(said).toHaveTextContent(`${formatDay(dayAt(-20))} · işleyen: ${ME.name}`);
    expect(core.rows).toHaveLength(1);
    await user.click(within(box).getByRole('button', { name: 'Sıradaki kişi' }));
    expect(within(box).getByRole('searchbox', { name: 'Kişi' })).toHaveValue('');
    expect(within(box).queryByRole('alert')).toBeNull();
  });

  it('records who else took the money, and on which day', async () => {
    const core = clubMembershipsCore();
    const user = userEvent.setup();
    render(<MembershipsPage />);
    const box = await openDrawer(user);
    await pick(user, box, 'Ayşe Yılmaz');
    await user.click(within(box).getByRole('radio', { name: 'Elden' }));
    await user.click(within(box).getByRole('button', { name: 'Parayı alan Ben' }));
    const picker = await screen.findByRole('dialog', { name: 'Parayı alan' });
    await user.type(within(picker).getByRole('searchbox'), 'mert');
    await user.click(await within(picker).findByRole('button', { name: /Mert Ak/ }));
    const day = await within(box).findByRole('textbox', { name: 'Gün' });
    expect(day).toHaveValue(formatDay(todayInTurkey()));
    await user.clear(day);
    await user.type(day, formatDay(dayAt(-2)));
    // The fee changed since the page was read: what is said is what core wrote
    core.years = [{ ...THIS_YEAR, feeKurus: 3000 }];
    await user.click(save(box));
    await within(box).findByText(/Ayşe Yılmaz kaydedildi .+ · 30 TL · parayı alan: Mert Ak$/);
    expect(core.sent()[0].body).toEqual({
      seasonId: 's-now',
      userId: 'u-ayse',
      method: 'cash',
      receivedBy: MERT.id,
      receivedOn: dayAt(-2),
    });
    // The next person: today, and the same receiver as long as the page is open
    expect(within(box).getByRole('button', { name: 'Parayı alan Mert Ak' })).toBeInTheDocument();
    expect(within(box).getByRole('textbox', { name: 'Gün' })).toHaveValue(
      formatDay(todayInTurkey()),
    );
  });

  it('keeps the receiver when the drawer is closed and opened again', async () => {
    const core = clubMembershipsCore();
    const user = userEvent.setup();
    render(<MembershipsPage />);
    let box = await openDrawer(user);
    await user.click(within(box).getByRole('button', { name: 'Parayı alan Ben' }));
    const picker = await screen.findByRole('dialog', { name: 'Parayı alan' });
    await user.type(within(picker).getByRole('searchbox'), 'mert');
    await user.click(await within(picker).findByRole('button', { name: /Mert Ak/ }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Parayı alan' })).toBeNull());
    await user.keyboard('{Escape}');
    // Nothing typed is lost: it closes unasked
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Üye kaydet' })).toBeNull());
    box = await openDrawer(user);
    expect(within(box).getByRole('button', { name: 'Parayı alan Mert Ak' })).toBeInTheDocument();
    await pick(user, box, 'Ayşe Yılmaz');
    await user.click(within(box).getByRole('radio', { name: 'Elden' }));
    await user.click(save(box));
    await within(box).findByText(/Ayşe Yılmaz kaydedildi/);
    expect(core.sent()[0].body).toMatchObject({ receivedBy: MERT.id });
  });

  it('does not save a day that is not read yet, nor an empty one', async () => {
    const core = clubMembershipsCore();
    const user = userEvent.setup();
    render(<MembershipsPage />);
    const box = await openDrawer(user);
    await pick(user, box, 'Ayşe Yılmaz');
    await user.click(within(box).getByRole('radio', { name: 'Elden' }));
    const day = within(box).getByRole('textbox', { name: 'Gün' });
    await user.clear(day);
    await user.type(day, '01.0{Enter}');
    expect(core.sent()).toHaveLength(0);
    await user.clear(day);
    await user.tab();
    expect(save(box)).toHaveAttribute('aria-disabled', 'true');
  });

  it('puts core’s reason at the field it is about', async () => {
    const core = clubMembershipsCore();
    const user = userEvent.setup();
    render(<MembershipsPage />);
    const box = await openDrawer(user);
    await user.click(within(box).getByRole('button', { name: 'Hesabı yok' }));
    await user.type(within(box).getByRole('textbox', { name: 'Ad soyad' }), 'Işıl Ak');
    const email = within(box).getByRole('textbox', { name: 'E-posta' });
    await user.type(email, 'ışıl@example.test');
    await user.click(within(box).getByRole('radio', { name: 'Elden' }));
    core.refuse = {
      status: 400,
      body: { code: 'membership_invalid', field: 'email', reason: 'ascii' },
    };
    await user.click(save(box));
    expect(await within(box).findByRole('alert')).toHaveTextContent('Adreste Türkçe harf var');
    await waitFor(() => expect(email).toHaveFocus());
    expect(email).toBeInvalid();
    expect(email).toHaveAccessibleDescription(/Türkçe harf/);
    expect(email).toHaveValue('ışıl@example.test');
  });
});

describe('Üyelik: one payment, one record', () => {
  async function filled(user: ReturnType<typeof userEvent.setup>) {
    render(<MembershipsPage />);
    const box = await openDrawer(user);
    await pick(user, box, 'Ayşe Yılmaz');
    await user.click(within(box).getByRole('radio', { name: 'Elden' }));
    return box;
  }

  it('sends one request for two presses', async () => {
    const core = clubMembershipsCore();
    let release = () => {};
    core.hold = new Promise((resolve) => {
      release = resolve;
    });
    const user = userEvent.setup();
    const box = await filled(user);
    const form = save(box).closest('form')!;
    // Both in one turn, before the button can look busy
    act(() => {
      fireEvent.submit(form);
      fireEvent.submit(form);
    });
    // Nor does leaving lose the answer
    await user.keyboard('{Escape}');
    expect(box).toBeVisible();
    await act(async () => release());
    expect(await within(box).findByText(/Ayşe Yılmaz kaydedildi/)).toBeVisible();
    expect(core.sent()).toHaveLength(1);
  });

  it('keeps what was typed when the answer is lost, and asks again with the same key', async () => {
    const core = clubMembershipsCore();
    core.lose = true;
    const user = userEvent.setup();
    const box = await filled(user);
    await user.click(save(box));
    expect(await within(box).findByRole('alert')).toHaveTextContent(
      'Yanıt gelmedi; Ayşe Yılmaz kaydedilmiş olabilir',
    );
    // Another payment waits until this one is known
    expect(within(box).getByText('Ayşe Yılmaz')).toBeInTheDocument();
    expect(within(box).getByRole('button', { name: 'Kişiyi değiştir' })).toBeDisabled();
    expect(within(box).getByRole('radio', { name: 'Elden' })).toBeChecked();
    expect(within(box).getByRole('textbox', { name: 'Gün' })).toBeDisabled();
    await user.click(within(box).getByRole('button', { name: 'Yeniden dene' }));
    expect(await within(box).findByText(/Ayşe Yılmaz kaydedildi/)).toBeVisible();
    const [first, second] = core.sent();
    expect(second).toEqual(first);
    expect(core.rows).toHaveLength(1);
  });

  it('writes it on the second try when core never got the first', async () => {
    const core = clubMembershipsCore();
    core.refuse = { status: 504, body: {} };
    const user = userEvent.setup();
    const box = await filled(user);
    await user.click(save(box));
    await user.click(await within(box).findByRole('button', { name: 'Yeniden dene' }));
    expect(await within(box).findByText(/Ayşe Yılmaz kaydedildi/)).toBeVisible();
    expect(core.rows).toHaveLength(1);
  });

  it('does not say saved for a record cancelled since; pressing again is a new one', async () => {
    const core = clubMembershipsCore();
    core.lose = true;
    const user = userEvent.setup();
    const box = await filled(user);
    await user.click(save(box));
    await within(box).findByRole('button', { name: 'Yeniden dene' });
    core.rows[0] = { ...core.rows[0], state: 'cancelled' };
    await user.click(within(box).getByRole('button', { name: 'Yeniden dene' }));
    expect(await within(box).findByRole('alert')).toHaveTextContent('şu an üye değil');
    expect(within(box).queryByText(/Ayşe Yılmaz kaydedildi/)).toBeNull();
    await user.click(save(box));
    expect(await within(box).findByText(/Ayşe Yılmaz kaydedildi/)).toBeVisible();
    const [first, second, third] = core.sent();
    expect(second.key).toBe(first.key);
    expect(third.key).not.toBe(first.key);
    expect(core.rows.map((row) => row.state)).toEqual(['active', 'cancelled']);
  });

  it('asks before a payment of unknown fate is left, then reads the list again', async () => {
    const core = clubMembershipsCore();
    core.lose = true;
    const user = userEvent.setup();
    const box = await filled(user);
    await user.click(save(box));
    await within(box).findByRole('button', { name: 'Yeniden dene' });
    await user.keyboard('{Escape}');
    const question = await screen.findByRole('alertdialog');
    expect(question).toHaveTextContent('Ayşe Yılmaz kaydedilmiş olabilir. Kapatılsın mı?');
    await user.click(within(question).getByRole('button', { name: 'Kapat' }));
    expect(await screen.findByText('Ayşe Yılmaz')).toBeInTheDocument();
  });

  it('leaves the form open to change when core says nothing was written', async () => {
    const core = clubMembershipsCore();
    core.refuse = { status: 503, body: { code: 'membership_unavailable' } };
    const user = userEvent.setup();
    const box = await filled(user);
    await user.click(save(box));
    expect(await within(box).findByRole('alert')).toHaveTextContent('hiçbir şey yazılmadı');
    await user.click(within(box).getByRole('radio', { name: 'Havale' }));
    await user.click(save(box));
    await within(box).findByText(/Ayşe Yılmaz kaydedildi/);
    expect(core.rows.map((row) => row.method)).toEqual(['transfer']);
  });
});

describe('Üyelik: years', () => {
  it('records a late payment in last year, with its day, and comes back to this one', async () => {
    const core = clubMembershipsCore([THIS_YEAR, LAST_YEAR]);
    const user = userEvent.setup();
    render(<MembershipsPage />);
    const box = await openDrawer(user);
    await pick(user, box, 'Ayşe Yılmaz');
    await user.click(within(box).getByRole('radio', { name: 'Elden' }));
    const choice = within(box).getByRole('combobox', { name: /^Yıl/ });
    expect(choice).toHaveDisplayValue('2026–2027 yılı');
    await user.selectOptions(choice, '2025–2026 yılı');
    expect(within(box).getByText('Yalnız geç yazılan ödeme için')).toBeInTheDocument();
    expect(within(box).getByText('Ödeme (15 TL)')).toBeInTheDocument();
    const day = within(box).getByRole('textbox', { name: 'Para hangi gün alındı?' });
    expect(day).toHaveValue('');
    expect(save(box)).toHaveAttribute('aria-disabled', 'true');
    await user.type(day, formatDay(dayAt(-105)));
    await user.click(save(box));
    expect(await within(box).findByText(/kaydedildi \(2025–2026 yılı\) · 15 TL/)).toBeVisible();
    expect(core.sent()[0].body).toEqual({
      seasonId: 's-old',
      userId: 'u-ayse',
      method: 'cash',
      receivedOn: dayAt(-105),
    });
    expect(within(box).getByRole('combobox', { name: /^Yıl/ })).toHaveDisplayValue(
      '2026–2027 yılı',
    );
    await user.keyboard('{Escape}');
    // Not in this year's list, but in last year's
    expect(await screen.findByText('Bu yıl için kayıt yok')).toBeInTheDocument();
    await user.selectOptions(
      screen.getByRole('combobox', { name: 'Üyelik yılı' }),
      '2025–2026 yılı',
    );
    expect(await screen.findByText('Ayşe Yılmaz')).toBeInTheDocument();
    expect(window.location.search).toBe('?yil=s-old');
  });

  it('chooses no year while this one is not opened', async () => {
    const core = clubMembershipsCore([LAST_YEAR]);
    const user = userEvent.setup();
    render(<MembershipsPage />);
    expect(await screen.findByText('Bu yılın üyeliği açılmadı.')).toBeInTheDocument();
    expect(screen.getByText('YK açınca kayıt yapabilirsin.')).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Üyelik yılı' })).toHaveDisplayValue('Yıl seç');
    expect(core.calls.map((call) => call.path)).toEqual(['/v1/memberships/years']);
    const box = await openDrawer(user);
    await pick(user, box, 'Ayşe Yılmaz');
    await user.click(within(box).getByRole('radio', { name: 'Elden' }));
    const choice = within(box).getByRole('combobox', { name: /^Yıl/ });
    expect(choice).toHaveDisplayValue('Yıl seç');
    expect(save(box)).toHaveAttribute('aria-disabled', 'true');
    await user.selectOptions(choice, '2025–2026 yılı');
    expect(
      within(box).getByRole('textbox', { name: 'Para hangi gün alındı?' }),
    ).toBeInTheDocument();
  });

  it('tells the recorder to wait for YK before the first year, and not YK or DK', async () => {
    clubMembershipsCore([]);
    const { unmount } = render(<MembershipsPage />);
    expect(await screen.findByText('Üyelik yılı açılmadı.')).toBeInTheDocument();
    expect(screen.getByText('YK açınca kayıt yapabilirsin.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Üye kaydet' })).toBeNull();
    unmount();
    as('dk');
    render(<MembershipsPage />);
    expect(await screen.findByText('Üyelik yılı açılmadı.')).toBeInTheDocument();
    expect(screen.queryByText('YK açınca kayıt yapabilirsin.')).toBeNull();
  });

  it('does not offer a year that has not begun', async () => {
    clubMembershipsCore([
      { ...THIS_YEAR, seasonId: 's-next', label: '2027–2028', state: 'upcoming' },
      THIS_YEAR,
    ]);
    as('yk');
    render(<MembershipsPage />);
    const choice = await screen.findByRole('combobox', { name: 'Üyelik yılı' });
    expect(within(choice).getAllByRole('option')).toHaveLength(1);
  });
});

describe('Üyelik: the year’s settings', () => {
  const settings = (core: ReturnType<typeof clubMembershipsCore>) =>
    core.calls.flatMap((call) => (call.settings ? [{ path: call.path, ...call.settings }] : []));
  const box = (within_: HTMLElement, name: string) =>
    within(within_).getByRole('textbox', { name });
  async function fill(user: ReturnType<typeof userEvent.setup>, field: HTMLElement, text: string) {
    await user.clear(field);
    await user.type(field, text);
  }
  async function choose(user: ReturnType<typeof userEvent.setup>, form: HTMLElement, name: string) {
    const choice = within(form).getByRole('combobox', { name: 'Yıl kaydı' });
    await user.selectOptions(choice, await within(choice).findByRole('option', { name }));
  }
  beforeEach(() => as('yk'));

  it('chooses no season record by itself, and warns of one from other days', async () => {
    const core = clubMembershipsCore([]);
    core.seasons = [{ id: 's-old', name: '2024-2025' }];
    const user = userEvent.setup();
    render(<MembershipsPage />);
    await user.click(await screen.findByRole('button', { name: 'Yıl aç' }));
    const form = await screen.findByRole('dialog', { name: 'Yıl aç' });
    // An old record alone is no year to open: a new one can be made
    expect(await within(form).findByRole('link', { name: 'yıl kaydı oluştur' })).toBeVisible();
    expect(within(form).getByRole('combobox', { name: 'Yıl kaydı' })).toHaveDisplayValue('Seç');
    expect(within(form).queryByRole('textbox')).toBeNull();
    await choose(user, form, '2024-2025');
    expect(within(form).getByRole('link', { name: 'yıl kaydı oluştur' })).toBeVisible();
    expect(within(form).queryByText(/yıl kaydına uymuyor/)).toBeNull();
    await user.type(box(form, 'İlk gün'), formatDay(dayAt(-10)));
    expect(
      await within(form).findByText('Günler 2024-2025 yıl kaydına uymuyor'),
    ).toBeInTheDocument();
    expect(within(form).getByText(/^2024-2025 yıl kaydı .+ açılır; geri alınmaz\.$/)).toBeVisible();
    expect(settings(core)).toEqual([]);
  });

  it('opens the first year, its last day offered as 31 August', async () => {
    const core = clubMembershipsCore([]);
    const user = userEvent.setup();
    render(<MembershipsPage />);
    expect(await screen.findByText('Üyelik yılı açılmadı.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Yıl aç' }));
    const form = await screen.findByRole('dialog', { name: 'Yıl aç' });
    await choose(user, form, '2026-2027');
    expect(within(form).getByText('Yönetim görevlerinin bitişi ayrı bir tarihtir.')).toBeVisible();
    expect(box(form, 'İlk gün')).toHaveValue('');
    expect((box(form, 'Son gün') as HTMLInputElement).value).toMatch(/^31\.08\.\d{4}$/);
    const press = within(form).getByRole('button', { name: 'Yılı aç' });
    expect(press).toHaveAttribute('aria-disabled', 'true');
    expect(within(form).queryByText(/günleriyle açılır/)).toBeNull();
    await fill(user, box(form, 'Ücret (TL)'), 'yirmi');
    await user.type(box(form, 'İlk gün'), formatDay(dayAt(-10)));
    await fill(user, box(form, 'Son gün'), formatDay(dayAt(200)));
    await user.type(box(form, 'Nasıl ödenir'), 'Stantta elden');
    expect(press).toHaveAccessibleDescription(
      `2026-2027 yıl kaydı ${formatDay(dayAt(-10))} – ${formatDay(dayAt(200))} günleriyle açılır; geri alınmaz.`,
    );
    await user.click(press);
    expect(await within(form).findByRole('alert')).toHaveTextContent('Ücreti 20 ya da 20,50 gibi');
    expect(settings(core)).toEqual([]);
    await waitFor(() => expect(box(form, 'Ücret (TL)')).toHaveFocus());
    await fill(user, box(form, 'Ücret (TL)'), '20,50');
    await user.click(press);
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: /^Yıl (aç|ayarı)$/ })).toBeNull(),
    );
    expect(settings(core)).toEqual([
      {
        path: '/v1/seasons/s-now/membership',
        startsOn: dayAt(-10),
        endsOn: dayAt(200),
        feeKurus: 2050,
        paymentNote: 'Stantta elden',
      },
    ]);
    // The button that opened it is gone with the empty page
    expect(await screen.findByRole('button', { name: 'Üye kaydet' })).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Yenile' })).toHaveFocus());
  });

  it('changes the fee during the year; the records keep theirs', async () => {
    const core = clubMembershipsCore([{ ...THIS_YEAR, members: 1, paymentNote: 'Elden' }]);
    core.rows.push(membership({}));
    const user = userEvent.setup();
    render(<MembershipsPage />);
    await user.click(await screen.findByRole('button', { name: 'Yıl ayarı' }));
    const form = await screen.findByRole('dialog', { name: 'Yıl ayarı' });
    expect(box(form, 'Ücret (TL)')).toHaveValue('20');
    expect(within(form).getByText('Yeni ücret sonraki kayıtlar içindir.')).toBeInTheDocument();
    await fill(user, box(form, 'Ücret (TL)'), '30{Enter}');
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: /^Yıl (aç|ayarı)$/ })).toBeNull(),
    );
    expect(settings(core)).toEqual([
      {
        path: '/v1/seasons/s-now/membership',
        startsOn: THIS_YEAR.startsOn,
        endsOn: THIS_YEAR.endsOn,
        feeKurus: 3000,
        paymentNote: 'Elden',
      },
    ]);
    expect(await screen.findByText('Elden · 20 TL')).toBeInTheDocument();
  });

  it('asks how many memberships an earlier last day ends', async () => {
    const core = clubMembershipsCore([{ ...THIS_YEAR, members: 48 }]);
    const user = userEvent.setup();
    render(<MembershipsPage />);
    await user.click(await screen.findByRole('button', { name: 'Yıl ayarı' }));
    const form = await screen.findByRole('dialog', { name: 'Yıl ayarı' });
    await fill(user, box(form, 'Son gün'), formatDay(dayAt(30)));
    await user.click(within(form).getByRole('button', { name: 'Kaydet' }));
    let question = await screen.findByRole('alertdialog');
    expect(question).toHaveTextContent(/^48 kişinin üyeliği \d+ \S+ \d{4}'[dt][ea] biter/);
    await user.click(within(question).getByRole('button', { name: 'Vazgeç' }));
    expect(settings(core)).toEqual([]);
    await user.click(within(form).getByRole('button', { name: 'Kaydet' }));
    question = await screen.findByRole('alertdialog');
    await user.click(within(question).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(settings(core)).toMatchObject([{ endsOn: dayAt(30) }]));
  });

  it('puts core’s refusal of a day under that day', async () => {
    const core = clubMembershipsCore([THIS_YEAR, LAST_YEAR]);
    core.rows.push(membership({}));
    const user = userEvent.setup();
    render(<MembershipsPage />);
    await user.click(await screen.findByRole('button', { name: 'Yıl ayarı' }));
    const form = await screen.findByRole('dialog', { name: 'Yıl ayarı' });
    const first = box(form, 'İlk gün');
    await fill(user, first, formatDay(dayAt(-300)));
    await user.click(within(form).getByRole('button', { name: 'Kaydet' }));
    expect(await within(form).findByRole('alert')).toHaveTextContent('başka bir yılla çakışıyor');
    expect(first).toHaveAccessibleDescription(/çakışıyor/);
    await waitFor(() => expect(first).toHaveFocus());
    await fill(user, first, formatDay(dayAt(-20)));
    await user.click(within(form).getByRole('button', { name: 'Kaydet' }));
    expect(await within(form).findByRole('alert')).toHaveTextContent('ilk gün ileri alınamaz');
    expect(first).toHaveValue(formatDay(dayAt(-20)));
  });

  it('prepares the next year from the end of this one, before it begins', async () => {
    const soon = { ...THIS_YEAR, endsOn: dayAt(20), paymentNote: 'Elden' };
    const core = clubMembershipsCore([soon, LAST_YEAR]);
    core.seasons = [
      { id: 's-next', name: '2027-2028' },
      { id: 's-now', name: '2026-2027' },
      { id: 's-old', name: '2025-2026' },
    ];
    const user = userEvent.setup();
    render(<MembershipsPage />);
    // The days are counted from today: the year left may be within one calendar year
    expect(
      await screen.findByText(/^(\d{4}–\d{4}|Sonraki üyelik) yılı açılmadı\.$/),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Yıl aç' }));
    const form = await screen.findByRole('dialog', { name: 'Yıl aç' });
    const choice = within(form).getByRole('combobox', { name: 'Yıl kaydı' });
    await choose(user, form, '2027-2028');
    // The year that is over does not change
    expect(within(choice).queryByRole('option', { name: /2025-2026/ })).toBeNull();
    expect(box(form, 'İlk gün')).toHaveValue(formatDay(dayAt(21)));
    expect(box(form, 'Ücret (TL)')).toHaveValue('20');
    expect(box(form, 'Nasıl ödenir')).toHaveValue('Elden');
    expect(within(form).getByText(/başlar\. O güne kadar kayıt alınmaz\./)).toBeInTheDocument();
    await user.click(within(form).getByRole('button', { name: 'Yılı aç' }));
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: /^Yıl (aç|ayarı)$/ })).toBeNull(),
    );
    expect(settings(core)).toMatchObject([
      { path: '/v1/seasons/s-next/membership', startsOn: dayAt(21) },
    ]);
    await waitFor(() => expect(screen.queryByText(/yılı açılmadı\.$/)).toBeNull());
  });

  it('says when a year set ahead begins, to YK alone', async () => {
    clubMembershipsCore([NEXT_YEAR]);
    render(<MembershipsPage />);
    expect(await screen.findByText(/^2027–2028 yılı .+ başlar\.$/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Yıl aç' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Yıl ayarı' })).toBeInTheDocument();
  });

  it('points to the season records when there is none to open', async () => {
    const core = clubMembershipsCore([]);
    core.seasons = [];
    const user = userEvent.setup();
    render(<MembershipsPage />);
    await user.click(await screen.findByRole('button', { name: 'Yıl aç' }));
    const form = await screen.findByRole('dialog', { name: 'Yıl aç' });
    expect(await within(form).findByRole('link', { name: 'yıl kaydı oluştur' })).toHaveAttribute(
      'href',
      '/seasons',
    );
    expect(within(form).queryByRole('textbox')).toBeNull();
  });

  it('lets DK read them, and shows the recorder neither', async () => {
    clubMembershipsCore([{ ...THIS_YEAR, paymentNote: 'Stantta elden' }]);
    as('dk');
    const user = userEvent.setup();
    const { unmount } = render(<MembershipsPage />);
    await user.click(await screen.findByRole('button', { name: 'Yıl ayarı' }));
    const read = await screen.findByRole('dialog', { name: 'Yıl ayarı' });
    expect(read).toHaveTextContent('Ücret20 TL');
    expect(read).toHaveTextContent(`Son gün${formatDay(THIS_YEAR.endsOn)}`);
    expect(read).toHaveTextContent('Stantta elden');
    expect(within(read).queryByRole('textbox')).toBeNull();
    expect(within(read).queryByRole('button', { name: 'Kaydet' })).toBeNull();
    unmount();
    as('recorder');
    render(<MembershipsPage />);
    expect(await screen.findByRole('button', { name: 'Üye kaydet' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Yıl/ })).toBeNull();
  });
});

describe('Üyelik: a record entered by mistake', () => {
  beforeEach(() => as('yk'));
  async function ask(user: ReturnType<typeof userEvent.setup>, name: string) {
    await user.click(await screen.findByRole('button', { name: `${name}: eylemler` }));
    await user.click(await screen.findByRole('menuitem', { name: 'Yanlış kaydı iptal et' }));
    return screen.findByRole('alertdialog');
  }

  it('is cancelled after its warning, stays in the list, and the person can be recorded again', async () => {
    const core = clubMembershipsCore();
    core.rows.push(membership({}));
    const user = userEvent.setup();
    render(<MembershipsPage />);
    const question = await ask(user, 'Ayşe Yılmaz');
    expect(question).toHaveTextContent('Ayşe Yılmaz: kayıt iptal edilsin mi?');
    expect(question).toHaveTextContent(
      'Artık 2026–2027 yılı üyesi sayılmaz; 20 TL toplamdan düşer',
    );
    expect(question).toHaveTextContent('Kişiye posta gider. İptal geri alınmaz.');
    expect(question).toHaveTextContent(
      'Yalnız yanlış girilen kayıt için. Vazgeçen kişi için kullanma: ücret geri verilmez, yıl sonuna kadar üye kalır.',
    );
    await user.click(within(question).getByRole('button', { name: 'Kaydı iptal et' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(await screen.findByText('Bu yıl için kayıt yok')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Üye kaydet' })).toHaveFocus());

    await user.click(screen.getByRole('button', { name: /İptal edilen/ }));
    expect(await screen.findByText(`${formatDay(todayInTurkey())} · ${ME.name}`)).toBeVisible();
    // Nothing brings it back, or cancels it twice
    expect(screen.queryByRole('button', { name: /eylemler/ })).toBeNull();

    const box = await openDrawer(user);
    await pick(user, box, 'Ayşe Yılmaz');
    await user.click(within(box).getByRole('radio', { name: 'Elden' }));
    await user.click(save(box));
    await within(box).findByText(/Ayşe Yılmaz kaydedildi/);
    expect(core.rows.map((row) => row.state)).toEqual(['active', 'cancelled']);
  });

  it('is done when the first try’s answer was lost and core says it is cancelled', async () => {
    const core = clubMembershipsCore();
    core.rows.push(membership({}));
    core.lose = true;
    const user = userEvent.setup();
    render(<MembershipsPage />);
    const question = await ask(user, 'Ayşe Yılmaz');
    await user.click(within(question).getByRole('button', { name: 'Kaydı iptal et' }));
    expect(await within(question).findByRole('alert')).toHaveTextContent('iptal edilmiş olabilir');
    await user.click(within(question).getByRole('button', { name: 'Kaydı iptal et' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(core.calls.filter((call) => call.path.endsWith('/cancel'))).toHaveLength(2);
  });

  it('is told from the record it repeats, one above the other', async () => {
    const core = clubMembershipsCore([{ ...THIS_YEAR, members: 3, duplicates: 1 }]);
    core.rows = [
      membership({
        id: 'm3',
        name: 'Ayşe Y',
        userId: undefined,
        state: 'duplicate',
        duplicateOf: 'm1',
      }),
      membership({ id: 'm2', name: 'Deniz Er', userId: 'u-deniz' }),
      membership({}),
    ];
    const user = userEvent.setup();
    render(<MembershipsPage />);
    await user.click(await screen.findByRole('button', { name: /Çift kayıt/ }));
    await waitFor(() => expect(screen.queryByText('Deniz Er')).toBeNull());
    const [, original, repeated] = screen.getAllByRole('row');
    expect(original).toHaveTextContent('Ayşe Yılmaz');
    expect(repeated).toHaveTextContent('Ayşe Y');
    // One duplicate on two rows: the count is not a range of the rows
    expect(screen.getAllByText('1 çift kayıt')).not.toHaveLength(0);
    expect(screen.queryByText('1–1 / 1')).toBeNull();
    // Either of the two leaves the other: the person stays a member, and is told nothing
    let question = await ask(user, 'Ayşe Yılmaz');
    expect(question).toHaveTextContent('Öteki kaydı kalır, üyeliği sürer; 20 TL toplamdan düşer');
    expect(question).not.toHaveTextContent(/sayılmaz|posta/);
    await user.click(within(question).getByRole('button', { name: 'Vazgeç' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    question = await ask(user, 'Ayşe Y');
    expect(question).toHaveTextContent('Öteki kaydı kalır, üyeliği sürer; 20 TL toplamdan düşer');
    await user.click(within(question).getByRole('button', { name: 'Kaydı iptal et' }));
    expect(await screen.findByText('Çift kayıt yok')).toBeInTheDocument();
    expect(core.rows.map((row) => [row.id, row.state])).toEqual([
      ['m3', 'cancelled'],
      ['m2', 'active'],
      ['m1', 'active'],
    ]);
  });

  it('does not say the membership ends when a duplicate is on another page', async () => {
    const core = clubMembershipsCore([{ ...THIS_YEAR, members: 80, duplicates: 1 }]);
    core.rows.push(membership({}));
    const user = userEvent.setup();
    render(<MembershipsPage />);
    const question = await ask(user, 'Ayşe Yılmaz');
    expect(question).toHaveTextContent('Başka kaydı yoksa artık 2026–2027 yılı üyesi sayılmaz');
    expect(question).toHaveTextContent('Üyeliği biterse kişiye posta gider.');
  });

  it('promises no mail while core sends none', async () => {
    (capabilitiesApi.get as jest.Mock).mockResolvedValue({
      can: { ...ROLES.yk, 'membership.mail': false },
    });
    const core = clubMembershipsCore();
    core.rows.push(membership({}));
    const user = userEvent.setup();
    render(<MembershipsPage />);
    expect(await ask(user, 'Ayşe Yılmaz')).not.toHaveTextContent('posta');
  });

  it('cannot be cancelled by who records or reads', async () => {
    for (const role of ['recorder', 'dk'] as const) {
      const core = clubMembershipsCore();
      core.rows.push(membership({}));
      as(role);
      const { unmount } = render(<MembershipsPage />);
      expect(await screen.findByText('Ayşe Yılmaz')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /eylemler/ })).toBeNull();
      unmount();
    }
  });
});

describe('Üyelik: the list', () => {
  const year = {
    ...THIS_YEAR,
    members: 48,
    unlinked: 5,
    duplicates: 1,
    cancelled: 1,
    amountKurus: 96050,
    receivers: [
      { receiver: MERT, payments: 40, amountKurus: 80000 },
      { payments: 8, amountKurus: 16050 },
    ],
  };
  function withRows() {
    const core = clubMembershipsCore([year]);
    core.rows = [
      membership({}),
      membership({ id: 'm2', name: 'Can Tok', userId: undefined, state: 'unlinked' }),
      membership({ id: 'm3', name: 'Elif Kaya', userId: ME.id }),
      membership({
        id: 'm4',
        name: 'Yanlış Kişi',
        state: 'cancelled',
        cancelledAt: `${dayAt(-1)}T09:00:00Z`,
        cancelledBy: undefined,
      }),
    ];
    return core;
  }

  it('gives DK the figures, each receiver’s total and no button to write', async () => {
    withRows();
    as('dk');
    render(<MembershipsPage />);
    expect(await screen.findByText('Can Tok')).toBeInTheDocument();
    const figures = screen.getByRole('group', { name: 'Özet' });
    expect(figures).toHaveTextContent(/Üye48.*Toplam960,50 TL.*Hesabını açmamış5/);
    const receivers = screen.getByRole('group', { name: 'Parayı alana göre toplam' });
    expect(receivers).toHaveTextContent('Mert Ak800 TL40 ödeme');
    expect(receivers).toHaveTextContent('Silinmiş kullanıcı160,50 TL8 ödeme');
    expect(screen.queryByRole('button', { name: 'Üye kaydet' })).toBeNull();
    expect(screen.queryByRole('button', { name: /eylemler/ })).toBeNull();
  });

  it('keeps the receivers’ totals from the recorder', async () => {
    withRows();
    render(<MembershipsPage />);
    expect(await screen.findByText('Can Tok')).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Parayı alana göre toplam' })).toBeNull();
    // The mail is for who has no account yet
    expect(screen.getAllByRole('button', { name: /eylemler/ })).toHaveLength(1);
    expect(screen.getAllByText('Kendi kaydını işledi').length).toBeGreaterThan(0);
  });

  it('offers no mail while core sends none, or does not say so', async () => {
    for (const mail of [{ 'membership.mail': false }, {}]) {
      withRows();
      (capabilitiesApi.get as jest.Mock).mockResolvedValue({
        can: { 'membership.read': true, 'membership.record': true, ...mail },
      });
      const { unmount } = render(<MembershipsPage />);
      expect(await screen.findByText('Can Tok')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /eylemler/ })).toBeNull();
      unmount();
    }
  });

  it('shows the cancelled ones with the day and the person, in their own view', async () => {
    withRows();
    const user = userEvent.setup();
    render(<MembershipsPage />);
    await screen.findByText('Can Tok');
    expect(screen.queryByText('Yanlış Kişi')).toBeNull();
    await user.click(screen.getByRole('button', { name: /İptal edilen/ }));
    expect(await screen.findByText('Yanlış Kişi')).toBeInTheDocument();
    expect(screen.getByText(`${formatDay(dayAt(-1))} · Silinmiş kullanıcı`)).toBeInTheDocument();
    expect(screen.queryByText('Can Tok')).toBeNull();
  });

  it('is closed to whoever core does not let read it', async () => {
    const core = withRows();
    as('leader');
    render(<MembershipsPage />);
    expect(
      await screen.findByRole('heading', { name: sceneTitle('forbidden') }),
    ).toBeInTheDocument();
    expect(core.calls).toHaveLength(0);
  });
});
