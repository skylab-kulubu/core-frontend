import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import MembershipsPage from '@/app/(authorized)/(panel)/memberships/page';
import { capabilitiesApi } from '@/lib/api/capabilities';
import {
  clubMembershipsCore,
  LAST_YEAR,
  NEXT_YEAR,
  renewalCounts,
  THIS_YEAR,
} from '@/test/club-memberships';

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn() }),
  usePathname: () => '/memberships',
  useSearchParams: () => new URLSearchParams(window.location.search),
}));
jest.mock('@/lib/api/capabilities', () => ({ capabilitiesApi: { get: jest.fn() } }));

const YK = {
  'membership.read': true,
  'membership.record': true,
  'membership.manage': true,
  'membership.mail': true,
  'membership.renewalMail': true,
};
const as = (can: Record<string, boolean>) =>
  (capabilitiesApi.get as jest.Mock).mockResolvedValue({ can });

const PATH = '/v1/memberships/renewal-mail';
const NAME = 'Yenileme postası gönder';
const YEARS = [{ ...THIS_YEAR, paymentNote: 'Kulüp odasında elden.\nYa da havaleyle.' }, LAST_YEAR];
const EARLIER = { sentAt: '2026-09-03T09:00:00.123456+03:00', people: 120 };

const button = () => screen.findByRole('button', { name: NAME });
const send = (box: HTMLElement) => within(box).getByRole('button', { name: 'Gönder' });

function setup(counts: Parameters<typeof renewalCounts>[0] | null = {}, years = YEARS) {
  const core = clubMembershipsCore(years);
  core.renewal = counts && renewalCounts(counts);
  render(<MembershipsPage />);
  return { core, user: userEvent.setup() };
}

async function preview(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await button());
  return screen.findByRole('alertdialog');
}

beforeEach(() => {
  jest.clearAllMocks();
  window.history.replaceState(null, '', '/memberships');
  as(YK);
});

describe('Yenileme postası: the first sending', () => {
  it('shows whom it goes to and the mail, and sends only from there', async () => {
    const { core, user } = setup();
    expect(await screen.findByText('Henüz gönderilmedi')).toBeVisible();
    const box = await preview(user);
    expect(core.renewalsSent()).toHaveLength(0);
    expect(box).toHaveAccessibleName('74 kişiye yenileme postası gönderilsin mi?');
    expect(box).toHaveAccessibleDescription(
      '2025–2026 yılında üye olup 2026–2027 yılı için yenilemeyenler, hesabını açmamış 2 üye dahil.',
    );
    expect(within(box).getByRole('group', { name: 'Gitmeyecekler' })).toHaveTextContent(
      /^Yenileyen41·Duyuruları kapatan3$/,
    );
    const mail = within(box).getByRole('group', { name: 'Posta metni' });
    expect(mail).toHaveTextContent('2026–2027 SKY LAB üyeliğini yenile');
    expect(mail).toHaveTextContent('Ücret: 20 TL');
    expect(mail).toHaveTextContent('Kulüp odasında elden. Ya da havaleyle.');
    // Not sent before: nothing to warn of
    expect(within(box).queryByText(/gönderildi/)).toBeNull();

    await user.click(send(box));
    expect(await screen.findByText('74 kişiye gönderiliyor')).toBeVisible();
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    const [sent] = core.renewalsSent();
    expect(sent.body).toEqual({});
    expect(sent.key).toBeTruthy();
    const last = await screen.findByRole('group', { name: 'Yenileme postası' });
    await waitFor(() => expect(last).toHaveTextContent(/son gönderim.*74 kişi$/));
    // Queued, not delivered: nowhere is it said to have reached anyone
    expect(document.body).not.toHaveTextContent(/ulaştı/);
  });

  it('leaves without sending', async () => {
    const { core, user } = setup();
    const box = await preview(user);
    await user.click(within(box).getByRole('button', { name: 'Vazgeç' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(core.renewalsSent()).toHaveLength(0);
    expect(await button()).toHaveFocus();
  });

  it('counts afresh each time it is opened', async () => {
    const { core, user } = setup();
    await button();
    core.renewal = renewalCounts({ recipients: 60, withoutAccount: 0 });
    const box = await preview(user);
    expect(box).toHaveAccessibleName('60 kişiye yenileme postası gönderilsin mi?');
    expect(box).not.toHaveTextContent('hesabını açmamış');
  });
});

describe('Yenileme postası: sent before', () => {
  it('warns of the last sending and still sends', async () => {
    const { core, user } = setup({ recipients: 50, lastSent: EARLIER });
    const strip = await screen.findByRole('group', { name: 'Yenileme postası' });
    expect(strip).toHaveTextContent('son gönderim3 Eylül 2026120 kişi');
    const box = await preview(user);
    expect(within(box).getByText("3 Eylül 2026'da 120 kişiye gönderildi.")).toBeVisible();
    expect(send(box)).toBeEnabled();
    await user.click(send(box));
    expect(await screen.findByText('50 kişiye gönderiliyor')).toBeVisible();
    // As core gave it, to the microsecond
    expect(core.renewalsSent()[0].body).toEqual({ lastSentAt: EARLIER.sentAt });
  });

  it('shows a sending made meanwhile, and asks again', async () => {
    const { core, user } = setup();
    const box = await preview(user);
    const other = { sentAt: '2026-12-26T11:32:00.5+03:00', people: 74 };
    core.renewal = renewalCounts({
      recipients: 5,
      withoutAccount: 0,
      skipped: { renewed: 41, optedOut: 3, waiting: 69, unreachable: 0 },
      lastSent: other,
    });
    await user.click(send(box));
    expect(await within(box).findByRole('alert')).toHaveTextContent(
      'Gönderilmedi. Bu pencere açıkken bir gönderim yapıldı: 26 Aralık 2026 11:32, 74 kişi.',
    );
    // The new numbers, and the new day to decide on
    expect(box).toHaveAccessibleName('5 kişiye yenileme postası gönderilsin mi?');
    expect(within(box).getByText("26 Aralık 2026'da 74 kişiye gönderildi.")).toBeVisible();
    expect(box).toHaveTextContent('Postası sırada olan69');
    expect(core.renewal.lastSent).toEqual(other);

    await user.click(send(box));
    expect(await screen.findByText('5 kişiye gönderiliyor')).toBeVisible();
    const [first, second] = core.renewalsSent();
    expect(second.body).toEqual({ lastSentAt: other.sentAt });
    expect(second.key).not.toBe(first.key);
  });

  it('does not send on numbers that could not be read again', async () => {
    const { core, user } = setup();
    const box = await preview(user);
    core.renewal = renewalCounts({ lastSent: EARLIER });
    core.refusePreview = { status: 503, body: { code: 'membership_unavailable' } };
    await user.click(send(box));
    expect(await within(box).findByRole('alert')).toHaveTextContent(
      'Yeni sayılar okunamadı; pencereyi kapatıp yeniden aç.',
    );
    expect(send(box)).toBeDisabled();
  });
});

describe('Yenileme postası: nobody to send to', () => {
  it('cannot be sent, and says why', async () => {
    const { user } = setup({
      recipients: 0,
      withoutAccount: 0,
      skipped: { renewed: 120, optedOut: 0, waiting: 0, unreachable: 0 },
      lastSent: EARLIER,
    });
    const box = await preview(user);
    expect(box).toHaveAccessibleName('Yenileme postası gidecek kimse yok');
    expect(box).toHaveAccessibleDescription('2025–2026 yılının bütün üyeleri yeniledi.');
    expect(send(box)).toBeDisabled();
    expect(within(box).queryByRole('group', { name: 'Posta metni' })).toBeNull();
  });

  it('is told so when the last of them renewed while the preview was open', async () => {
    const { core, user } = setup({ recipients: 1, withoutAccount: 0 });
    const box = await preview(user);
    core.renewal = renewalCounts({ recipients: 0, withoutAccount: 0 });
    await user.click(send(box));
    expect(await within(box).findByRole('alert')).toHaveTextContent('Gidecek kimse kalmadı.');
    expect(send(box)).toBeDisabled();
    await waitFor(() => expect(within(box).getByRole('button', { name: 'Vazgeç' })).toHaveFocus());
  });
});

describe('Yenileme postası: one sending', () => {
  it('sends once for two presses', async () => {
    const { core, user } = setup();
    const box = await preview(user);
    let release = () => {};
    core.hold = new Promise((resolve) => {
      release = resolve;
    });
    act(() => {
      fireEvent.click(send(box));
      fireEvent.click(send(box));
    });
    await act(async () => release());
    expect(await screen.findByText('74 kişiye gönderiliyor')).toBeVisible();
    expect(core.renewalsSent()).toHaveLength(1);
  });

  it('opens one preview for two presses', async () => {
    const { core } = setup();
    const open = await button();
    const before = core.calls.filter((call) => call.path === PATH).length;
    act(() => {
      fireEvent.click(open);
      fireEvent.click(open);
    });
    await screen.findByRole('alertdialog');
    expect(core.calls.filter((call) => call.path === PATH)).toHaveLength(before + 1);
  });

  it('asks again with the same key when the answer is lost', async () => {
    const { core, user } = setup();
    const box = await preview(user);
    core.lose = true;
    await user.click(send(box));
    expect(await within(box).findByRole('alert')).toHaveTextContent(
      'Yanıt gelmedi; posta gönderilmiş olabilir. Yeniden dene, ikinci kez gönderilmez.',
    );
    await user.click(send(box));
    expect(await screen.findByText('74 kişiye gönderiliyor')).toBeVisible();
    const [first, second] = core.renewalsSent();
    expect(second).toEqual(first);
  });

  it('says it was not sent when core could not, and keeps the preview', async () => {
    const { core, user } = setup();
    const box = await preview(user);
    core.refuse = { status: 503, body: { code: 'membership_unavailable' } };
    await user.click(send(box));
    expect(await within(box).findByRole('alert')).toHaveTextContent(
      /^Şu an gönderilemedi. Yeniden dene.$/,
    );
    expect(send(box)).toBeEnabled();
  });
});

describe('Yenileme postası: who has the button', () => {
  const settled = () => screen.findByText('Bu yıl için kayıt yok');
  const asked = (core: ReturnType<typeof clubMembershipsCore>) =>
    core.calls.filter((call) => call.path === PATH);
  // An error toast stands on the screen and in the live region that reads it out
  const said = async (text: string) =>
    expect((await screen.findAllByText(text)).length).toBeGreaterThan(0);
  const none = () => {
    expect(screen.queryByRole('button', { name: NAME })).toBeNull();
    expect(screen.queryByRole('group', { name: 'Yenileme postası' })).toBeNull();
  };

  it.each([
    ['who records', { ...YK, 'membership.manage': false, 'membership.renewalMail': false }],
    ['DK', { 'membership.read': true, 'membership.renewalMail': false }],
    // An older core names no such right
    ['YK of an older core', { ...YK, 'membership.renewalMail': undefined as never }],
  ])('is not drawn for %s, and nothing is asked', async (_, can) => {
    as(can);
    const { core } = setup();
    await settled();
    none();
    expect(asked(core)).toHaveLength(0);
  });

  it('is not drawn while core has the mail off', async () => {
    const { core } = setup(null);
    await settled();
    await waitFor(() => expect(asked(core)).toHaveLength(1));
    await act(async () => {});
    none();
  });

  it('is not drawn before this year is opened, nor without a year before it', async () => {
    const { core } = setup({}, [NEXT_YEAR, LAST_YEAR]);
    await screen.findByText('Bu yılın üyeliği açılmadı.');
    none();
    expect(asked(core)).toHaveLength(0);
  });

  it('is not drawn in the club’s first year', async () => {
    const { core } = setup({}, [THIS_YEAR]);
    await settled();
    none();
    expect(asked(core)).toHaveLength(0);
  });

  it('is drawn when the numbers cannot be read, and says so when pressed', async () => {
    const core = clubMembershipsCore(YEARS);
    core.renewal = renewalCounts();
    core.refusePreview = { status: 503, body: { code: 'membership_unavailable' } };
    const user = userEvent.setup();
    render(<MembershipsPage />);
    const open = await button();
    core.refusePreview = { status: 503, body: { code: 'membership_unavailable' } };
    await user.click(open);
    await said('Önizleme açılamadı. Yeniden dene.');
    expect(screen.queryByRole('alertdialog')).toBeNull();
    // Read now: the preview opens
    expect(await preview(user)).toBeVisible();
  });

  it('goes away when the mail is turned off while the page is open', async () => {
    const { core, user } = setup();
    const open = await button();
    core.renewal = null;
    await user.click(open);
    await said('Yenileme postası kapalı.');
    await waitFor(none);
  });
});
