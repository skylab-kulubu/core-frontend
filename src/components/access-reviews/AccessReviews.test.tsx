import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import AccessReviewsPage from '@/app/(authorized)/(panel)/access-reviews/page';
import {
  accessReviewsApi,
  type AccessReview,
  type ReviewItem,
  type ReviewTarget,
} from '@/lib/api/access-reviews';
import { ProblemError } from '@/lib/api/core';
import { managementMembershipsApi } from '@/lib/api/management-memberships';
import type { CapabilitiesState } from '@/lib/capabilities-context';
import { addDays } from '@/lib/access-reviews';
import { formatDay, todayInTurkey } from '@/lib/subject-requests';
import { CONFIRM_STALL_MS } from '@/lib/ui/use-confirm';

let capabilities: CapabilitiesState;
const mockCorrect = jest.fn();
const mockPush = jest.fn();

jest.mock('next/navigation', () => ({
  useRouter: () => ({ replace: jest.fn(), push: mockPush }),
  usePathname: () => '/access-reviews',
  // The address as the browser holds it, as Next keeps it
  useSearchParams: () => {
    const { useMemo, useSyncExternalStore } = jest.requireActual('react');
    const text = useSyncExternalStore(
      (changed: () => void) => {
        // Closing the panel goes back over the entry that opened it
        for (const event of ['address', 'popstate']) window.addEventListener(event, changed);
        return () => {
          for (const event of ['address', 'popstate']) window.removeEventListener(event, changed);
        };
      },
      () => window.location.search,
    );
    return useMemo(() => new URLSearchParams(text), [text]);
  },
}));
for (const name of ['pushState', 'replaceState'] as const) {
  const write = window.history[name].bind(window.history);
  jest
    .spyOn(window.history, name)
    .mockImplementation((...args: Parameters<History['pushState']>) => {
      write(...args);
      window.dispatchEvent(new Event('address'));
    });
}
jest.mock('@/context/AuthContext', () => ({ useAuth: () => ({ user: { id: 'ben' } }) }));
jest.mock('@/lib/capabilities-context', () => ({
  useCapabilities: () => capabilities,
  useCorrectPendingReviewItems: () => mockCorrect,
}));
jest.mock('@/lib/api/management-memberships', () => ({
  managementMembershipsApi: { list: jest.fn() },
}));
jest.mock('@/lib/api/access-reviews', () => ({
  DECISIONS_AT_ONCE: 200,
  accessReviewsApi: {
    list: jest.fn(),
    items: jest.fn(),
    decide: jest.fn(),
    apply: jest.fn(),
    start: jest.fn(),
    close: jest.fn(),
  },
}));

const api = accessReviewsApi as jest.Mocked<typeof accessReviewsApi>;
const listTerms = managementMembershipsApi.list as jest.Mock;

const WRITER = { can: { 'group.read': true, 'group.write': true } };
const READER = { can: { 'group.read': true, 'group.write': false } };
const LEADER = {
  can: { 'group.read': false, 'group.write': false },
  managedTeams: [{ id: 'g1', path: '/UYELER/ARGE/WEBLAB', code: 'WEBLAB' }],
};

const DAY = 24 * 60 * 60 * 1000;
const inDays = (days: number) => new Date(Date.now() + days * DAY).toISOString();
const NONE = { keep: 0, remove: 0, undecided: 0, gone: 0, removed: 0, skipped: 0, failed: 0 };

const weblab = (over: Partial<ReviewTarget> = {}): ReviewTarget => ({
  ...NONE,
  scope: 'team_member',
  groupId: 'g1',
  groupPath: '/UYELER/ARGE/WEBLAB',
  undecided: 3,
  pending: 2,
  ...over,
});
const skymail: ReviewTarget = {
  ...NONE,
  scope: 'app_assignment',
  clientId: 'skymail',
  appName: 'SkyMail',
  keep: 1,
  pending: 0,
};

const review = (over: Partial<AccessReview> = {}): AccessReview => ({
  id: 'r1',
  kind: 'yearly',
  status: 'open',
  scopes: ['team_member'],
  dryRun: false,
  opensAt: inDays(-10),
  closesAt: inDays(12),
  openedAt: inDays(-10),
  closedAt: null,
  counts: { ...NONE, undecided: 3 },
  pending: 2,
  targets: [weblab()],
  missingApps: [],
  summary: null,
  ...over,
});

const person = (id: string, name: string, over: Partial<ReviewItem> = {}): ReviewItem => ({
  id,
  scope: 'team_member',
  groupId: 'g1',
  groupPath: '/UYELER/ARGE/WEBLAB',
  userId: id,
  firstName: name,
  lastName: 'K',
  email: `${id}***@example.com`,
  ytuLinked: true,
  since: '2025-10-01T09:00:00Z',
  decision: null,
  decidedBy: null,
  decidedAt: null,
  canDecide: true,
  self: false,
  gone: false,
  outcome: null,
  ...over,
});

const PEOPLE = [
  person('a', 'Ada'),
  person('b', 'Bora'),
  person('ben', 'Ece', { self: true, canDecide: false }),
];

function open(reviews: AccessReview[], items: ReviewItem[] = PEOPLE, data: object = LEADER) {
  capabilities = { status: 'ready', data };
  api.list.mockResolvedValue(reviews);
  api.items.mockResolvedValue(items);
  return render(<AccessReviewsPage />);
}

const answer = (name: string, decision: 'Kalsın' | 'Çıksın') =>
  within(screen.getByRole('group', { name })).getByRole('button', { name: decision });

beforeEach(() => {
  jest.clearAllMocks();
  window.history.replaceState(null, '', '/access-reviews');
  listTerms.mockResolvedValue([]);
  api.decide.mockImplementation(async (_id, decisions) => ({
    saved: decisions.length,
    gone: [],
    decidedAt: inDays(0),
  }));
});

describe('Erişim gözden geçirme', () => {
  it('opens a Leader’s only Team; answers go with Kaydet', async () => {
    const user = userEvent.setup();
    open([review()]);
    expect(await screen.findByRole('heading', { name: 'WEBLAB' })).toBeInTheDocument();
    expect(await screen.findByText('Ada K')).toBeInTheDocument();
    expect(api.items).toHaveBeenCalledWith('r1', { groupId: 'g1' });
    expect(mockCorrect).toHaveBeenLastCalledWith(2);
    await user.click(answer('Ada K', 'Kalsın'));
    await user.click(answer('Bora K', 'Çıksın'));
    expect(api.decide).not.toHaveBeenCalled();
    expect(screen.getAllByText('Kaydedilmedi')).toHaveLength(2);
    await user.click(screen.getByRole('button', { name: 'Kaydet (2 · 1 Çıksın)' }));
    expect(await screen.findByText('2 karar kaydedildi')).toBeInTheDocument();
    expect(api.decide.mock.calls).toEqual([
      [
        'r1',
        [
          { itemId: 'a', decision: 'keep' },
          { itemId: 'b', decision: 'remove' },
        ],
      ],
    ]);
    await waitFor(() => expect(screen.queryByText('Kaydedilmedi')).not.toBeInTheDocument());
    // The list and the figures are core's again
    expect(api.list).toHaveBeenCalledTimes(2);
    expect(api.items).toHaveBeenCalledTimes(2);
  });

  it('lets nobody answer for themselves, or see what was answered', async () => {
    open([review()]);
    expect(await screen.findByText('Kendi üyeliğin')).toBeInTheDocument();
    expect(screen.getByText('Karar sonra belli olur')).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Ece K' })).not.toBeInTheDocument();
    expect(screen.queryByRole('checkbox', { name: 'Ece K seç' })).not.toBeInTheDocument();
  });

  it('sends 250 answers in two requests', async () => {
    const user = userEvent.setup({ delay: null });
    window.history.replaceState(null, '', '/access-reviews?size=100');
    open(
      [review()],
      Array.from({ length: 250 }, (_, i) => person(`p${i}`, `Kişi${i}`)),
    );
    for (const page of [1, 2, 3]) {
      if (page > 1) {
        await user.click(screen.getAllByRole('button', { name: new RegExp(`\\b${page}$`) })[0]!);
      }
      await user.click(await screen.findByRole('checkbox', { name: 'Sayfadakilerin hepsini seç' }));
      await user.click(within(screen.getByRole('toolbar')).getByRole('button', { name: 'Kalsın' }));
    }
    await user.click(screen.getByRole('button', { name: 'Kaydet (250)' }));
    await screen.findByText('250 karar kaydedildi');
    expect(api.decide.mock.calls.map(([, decisions]) => decisions.length)).toEqual([200, 50]);
  }, 60_000);

  it('sends the rest again when core refuses some, and says whose', async () => {
    const user = userEvent.setup();
    api.decide.mockRejectedValueOnce(
      new ProblemError(403, 'Forbidden', {
        code: 'forbidden',
        fields: { items: [{ itemId: 'b', code: 'forbidden' }] },
      }),
    );
    open([review()]);
    await screen.findByText('Ada K');
    await user.click(answer('Ada K', 'Kalsın'));
    await user.click(answer('Bora K', 'Çıksın'));
    await user.click(screen.getByRole('button', { name: 'Kaydet (2 · 1 Çıksın)' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Bora K: Bu kişiye karar veremezsin.',
    );
    expect(api.decide.mock.calls[1]).toEqual(['r1', [{ itemId: 'a', decision: 'keep' }]]);
    expect(screen.queryByText('Kaydedilmedi')).not.toBeInTheDocument();
  });

  it('keeps the marked answers when core cannot take them', async () => {
    const user = userEvent.setup();
    api.decide.mockRejectedValue(
      new ProblemError(503, 'Service Unavailable', { code: 'protection_unverified' }),
    );
    open([review()]);
    await screen.findByText('Ada K');
    await user.click(answer('Ada K', 'Kalsın'));
    await user.click(screen.getByRole('button', { name: 'Kaydet (1)' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/^Ada K: /);
    expect(await screen.findByRole('button', { name: 'Kaydet (1)' })).toBeEnabled();
    expect(screen.getByText('Kaydedilmedi')).toBeInTheDocument();
  });

  it('asks before a link leaves unsaved answers', async () => {
    const user = userEvent.setup();
    listTerms.mockResolvedValue([{ id: 't1' }, { id: 't2' }]);
    open([review()]);
    await screen.findByText('Ada K');
    expect(await screen.findByText(/2 yönetim üyeliği/)).toBeInTheDocument();
    await user.click(answer('Ada K', 'Kalsın'));
    await user.click(screen.getByRole('link', { name: 'Dönem devri' }));
    const ask = await screen.findByRole('alertdialog');
    expect(ask).toHaveTextContent('Kaydedilmemiş değişiklikler silinsin mi?');
    expect(mockPush).not.toHaveBeenCalled();
    await user.click(within(ask).getByRole('button', { name: 'Vazgeç' }));
    expect(screen.getByRole('button', { name: 'Kaydet (1)' })).toBeInTheDocument();
  });

  it('takes a mark back when it is pressed again', async () => {
    const user = userEvent.setup();
    open([review()]);
    await screen.findByText('Ada K');
    await user.click(answer('Ada K', 'Kalsın'));
    expect(answer('Ada K', 'Kalsın')).toHaveAttribute('aria-pressed', 'true');
    await user.click(answer('Ada K', 'Kalsın'));
    expect(answer('Ada K', 'Kalsın')).toHaveAttribute('aria-pressed', 'false');
    expect(screen.queryByRole('button', { name: /^Kaydet/ })).not.toBeInTheDocument();
  });

  it('shows YK every target with what waits first, and names the apps left out', async () => {
    open(
      [
        review({
          targets: [skymail, weblab()],
          missingApps: [{ clientId: 'forms', appName: 'SkyForms' }, { clientId: 'yeni' }],
        }),
      ],
      PEOPLE,
      WRITER,
    );
    const rows = await screen.findAllByRole('button', { name: /^(WEBLAB|SkyMail)$/ });
    expect(rows.map((row) => row.getAttribute('aria-label') ?? row.textContent)).toEqual([
      'WEBLAB',
      'SkyMail',
    ]);
    expect(screen.getByText('Dönem dışında kalan: SkyForms, yeni')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Dönemi kapat' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /başlat/ })).not.toBeInTheDocument();
  });

  it('opens a target from the list and comes back with the marks kept', async () => {
    const user = userEvent.setup();
    open([review({ targets: [weblab(), skymail] })], PEOPLE, WRITER);
    await user.click(await screen.findByRole('button', { name: 'WEBLAB' }));
    await screen.findByText('Ada K');
    expect(window.location.search).toBe('?panel=g1');
    await user.click(answer('Ada K', 'Çıksın'));
    await user.click(screen.getByRole('button', { name: 'Hepsi' }));
    expect(await screen.findByRole('button', { name: 'SkyMail' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Kaydet (1 · 1 Çıksın)' })).toBeInTheDocument();
  });

  it('gives DK the answers without a button or a box', async () => {
    open(
      [review({ pending: 0, counts: { ...NONE, remove: 1, undecided: 1 } })],
      [
        person('a', 'Ada', {
          canDecide: false,
          decision: 'remove',
          decidedBy: { id: 'l', name: 'Lider Kişi' },
          decidedAt: '2027-06-01T09:00:00Z',
        }),
        person('b', 'Bora', { canDecide: false }),
      ],
      READER,
    );
    expect(await screen.findByText('Lider Kişi, 01.06.2027')).toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Kalsın|Çıksın|kapat|başlat/ })).toBeNull();
    expect(screen.queryByText('Seni bekleyen')).not.toBeInTheDocument();
  });

  it('carries out the reader’s own removals, as many requests as it takes', async () => {
    const user = userEvent.setup();
    const mine = { decision: 'remove' as const, decidedBy: { id: 'ben', name: 'Ben' } };
    open(
      [review({ counts: { ...NONE, remove: 3 } })],
      [
        person('a', 'Ada', mine),
        person('b', 'Bora', mine),
        person('c', 'Cem', { decision: 'remove', decidedBy: { id: 'l', name: 'Lider' } }),
      ],
    );
    api.apply
      .mockResolvedValueOnce({ removed: 1, gone: 0, notApplied: [], remaining: 1 })
      .mockResolvedValueOnce({
        removed: 0,
        gone: 0,
        notApplied: [{ itemId: 'b', outcome: 'skipped_now_management' }],
        remaining: 0,
      });
    await screen.findByText('Ada K');
    await user.click(screen.getByRole('button', { name: 'Çıksın kararlarımı uygula' }));
    const ask = await screen.findByRole('alertdialog');
    expect(ask).toHaveTextContent('2 erişim şimdi kaldırılsın mı?');
    expect(ask).toHaveTextContent('WEBLAB: Ada K, Bora K.');
    await user.click(within(ask).getByRole('button', { name: 'Kaldır' }));
    expect(await within(ask).findByRole('alert')).toHaveTextContent(
      'Bora K: Kişi bu arada yönetim görevi aldı.',
    );
    expect(ask).toHaveTextContent('1 erişim kaldırılmadı');
    expect(api.apply).toHaveBeenCalledTimes(2);
    expect(await screen.findByText('Erişim kaldırıldı')).toBeInTheDocument();
  });

  describe('Çıksın kararlarımı uygula', () => {
    const mine = { decision: 'remove' as const, decidedBy: { id: 'ben', name: 'Ben' } };
    const ask = async (user: ReturnType<typeof userEvent.setup>) => {
      await user.click(await screen.findByRole('button', { name: 'Çıksın kararlarımı uygula' }));
      const dialog = await screen.findByRole('alertdialog');
      await user.click(within(dialog).getByRole('button', { name: 'Kaldır' }));
      return dialog;
    };
    const openMine = (names: string[]) =>
      open(
        [review({ counts: { ...NONE, remove: names.length } })],
        names.map((name) => person(name, name, mine)),
      );

    it('stops once a request gets nowhere, and asks for the ones left', async () => {
      const user = userEvent.setup();
      openMine(['Ada', 'Bora', 'Cem']);
      api.apply
        .mockResolvedValueOnce({ removed: 1, gone: 0, notApplied: [], remaining: 2 })
        .mockResolvedValueOnce({ removed: 0, gone: 0, notApplied: [], remaining: 2 });
      const dialog = await ask(user);
      expect(await within(dialog).findByRole('alert')).toHaveTextContent(
        'Kalanlar için biraz sonra tekrar dene.',
      );
      expect(dialog).toHaveTextContent('2 erişim şimdi kaldırılsın mı?');
      expect(api.apply).toHaveBeenCalledTimes(2);
    });

    it('goes on to the rest after a request whose removals were all refused', async () => {
      const user = userEvent.setup();
      openMine(['Ada', 'Bora', 'Cem']);
      const refused = (itemId: string) => ({ itemId, outcome: 'skipped_added_again' as const });
      api.apply
        .mockResolvedValueOnce({
          removed: 0,
          gone: 0,
          notApplied: [refused('Ada'), refused('Bora')],
          remaining: 1,
        })
        // The refused ones come last, and still count as left
        .mockResolvedValueOnce({
          removed: 1,
          gone: 0,
          notApplied: [refused('Ada')],
          remaining: 1,
        });
      const dialog = await ask(user);
      expect(await within(dialog).findByRole('alert')).toHaveTextContent(
        /^Ada K, Bora K: Kişi karardan sonra yeniden eklendi\.$/,
      );
      expect(dialog).toHaveTextContent('2 erişim kaldırılmadı');
      expect(api.apply).toHaveBeenCalledTimes(2);
    });

    it('says when core is carrying removals out already', async () => {
      const user = userEvent.setup();
      openMine(['Ada', 'Bora']);
      api.apply.mockRejectedValueOnce(new ProblemError(409, 'Conflict', { code: 'review_busy' }));
      const dialog = await ask(user);
      expect(await within(dialog).findByRole('alert')).toHaveTextContent(
        'Kararlar şu an uygulanıyor. Biraz sonra tekrar dene.',
      );
      expect(dialog).toHaveTextContent('2 erişim şimdi kaldırılsın mı?');
    });

    it('sends no further request once the question is closed', async () => {
      jest.useFakeTimers();
      try {
        const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
        openMine(['Ada', 'Bora']);
        let respond: (receipt: Awaited<ReturnType<typeof api.apply>>) => void = () => {};
        api.apply.mockImplementationOnce(
          () =>
            new Promise((resolve) => {
              respond = resolve;
            }),
        );
        const dialog = await ask(user);
        await act(async () => {
          jest.advanceTimersByTime(CONFIRM_STALL_MS);
        });
        await user.click(within(dialog).getByRole('button', { name: 'Vazgeç' }));
        await act(async () => respond({ removed: 1, gone: 0, notApplied: [], remaining: 1 }));
        // The toast, and its words for a screen reader
        expect((await screen.findAllByText('1 karar uygulanmadı.')).length).toBeGreaterThan(0);
        expect(api.apply).toHaveBeenCalledTimes(1);
      } finally {
        jest.useRealTimers();
      }
    });

    it('does not go on under a second question with the answer to the first', async () => {
      jest.useFakeTimers();
      try {
        const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
        openMine(['Ada', 'Bora']);
        let respond: (receipt: Awaited<ReturnType<typeof api.apply>>) => void = () => {};
        api.apply.mockImplementationOnce(
          () =>
            new Promise((resolve) => {
              respond = resolve;
            }),
        );
        const first = await ask(user);
        await act(async () => {
          jest.advanceTimersByTime(CONFIRM_STALL_MS);
        });
        await user.click(within(first).getByRole('button', { name: 'Vazgeç' }));
        await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
        await user.click(screen.getByRole('button', { name: 'Çıksın kararlarımı uygula' }));
        await screen.findByRole('alertdialog');
        await act(async () => respond({ removed: 1, gone: 0, notApplied: [], remaining: 1 }));
        await act(async () => {
          jest.advanceTimersByTime(1_000);
        });
        expect(api.apply).toHaveBeenCalledTimes(1);
        expect(screen.getByRole('alertdialog')).toBeInTheDocument();
      } finally {
        jest.useRealTimers();
      }
    });

    it('says how many core left without an answer', async () => {
      const user = userEvent.setup();
      openMine(['Ada', 'Bora', 'Cem']);
      api.apply.mockResolvedValueOnce({ removed: 1, gone: 0, notApplied: [], remaining: 0 });
      const dialog = await ask(user);
      expect(await within(dialog).findByRole('alert')).toHaveTextContent('2 karar uygulanmadı.');
      expect(api.apply).toHaveBeenCalledTimes(1);
    });

    it('is there for a DK member who leads a Team', async () => {
      open([review({ pending: 0, counts: { ...NONE, remove: 1 } })], PEOPLE, {
        ...READER,
        accessReview: { id: 'r1', closesAt: inDays(12), pendingItems: 0 },
      });
      expect(
        await screen.findByRole('button', { name: 'Çıksın kararlarımı uygula' }),
      ).toBeInTheDocument();
      expect(screen.getByText('Seni bekleyen')).toBeInTheDocument();
    });
  });

  it('closes the review after saying how many go and how many nobody answered', async () => {
    const user = userEvent.setup();
    open([review({ counts: { ...NONE, remove: 79, undecided: 26 } })], PEOPLE, WRITER);
    await screen.findByText('Ada K');
    // Someone answered since the page was read
    api.list.mockResolvedValue([review({ counts: { ...NONE, remove: 80, undecided: 25 } })]);
    api.close.mockResolvedValue(review({ status: 'closing' }));
    await user.click(screen.getByRole('button', { name: 'Dönemi kapat' }));
    const ask = await screen.findByRole('alertdialog');
    expect(ask).toHaveTextContent('80 “Çıksın” kararı uygulanır, 25 yanıtsız. Geri açılamaz.');
    expect(api.close).not.toHaveBeenCalled();
    await user.click(within(ask).getByRole('button', { name: 'Dönemi kapat' }));
    expect(await screen.findByText('Dönem kapatıldı')).toBeInTheDocument();
    expect(api.close).toHaveBeenCalledWith('r1');
  });

  it('counts the removals core has not come to as waiting while it closes', async () => {
    open([review({ status: 'closing', pending: 0, counts: { ...NONE, remove: 4, skipped: 2 } })]);
    const figure = async (label: string) =>
      (await screen.findByText(label)).parentElement as HTMLElement;
    expect(await figure('Uygulanacak')).toHaveTextContent('4');
    expect(await figure('Çıkarılmayan')).toHaveTextContent('2');
  });

  it('drops the marks and says so once the review takes no answers', async () => {
    const user = userEvent.setup();
    api.decide.mockRejectedValue(new ProblemError(409, 'Conflict', { code: 'review_closed' }));
    open([review()]);
    await screen.findByText('Ada K');
    await user.click(answer('Ada K', 'Kalsın'));
    api.list.mockResolvedValue([review({ status: 'closing', pending: 0 })]);
    await user.click(screen.getByRole('button', { name: 'Kaydet (1)' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Ada K: Dönem kapandı; artık karar alınmıyor.',
    );
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: /^Kaydet|^Kaydediliyor/ })).toBeNull(),
    );
    expect(screen.queryByText('Kaydedilmedi')).not.toBeInTheDocument();
  });

  it('asks before Vazgeç drops many marks', async () => {
    const user = userEvent.setup();
    open(
      [review()],
      Array.from({ length: 12 }, (_, i) => person(`p${i}`, `Kişi${i}`)),
    );
    await user.click(await screen.findByRole('checkbox', { name: 'Sayfadakilerin hepsini seç' }));
    await user.click(within(screen.getByRole('toolbar')).getByRole('button', { name: 'Çıksın' }));
    await user.click(screen.getByRole('button', { name: 'Vazgeç' }));
    const ask = await screen.findByRole('alertdialog');
    expect(ask).toHaveTextContent('12 kaydedilmemiş karar silinsin mi?');
    await user.click(within(ask).getByRole('button', { name: 'Kararları sil' }));
    await waitFor(() => expect(screen.queryByText('Kaydedilmedi')).not.toBeInTheDocument());
  });

  it('keeps the marks with their review when the reader looks at another', async () => {
    const user = userEvent.setup();
    const old = { id: 'r0', status: 'closed' as const, closedAt: inDays(-1), pending: 0 };
    open([review(), review(old)]);
    await screen.findByText('Ada K');
    await user.click(answer('Ada K', 'Kalsın'));
    act(() => window.history.pushState(null, '', '/access-reviews?review=r0'));
    expect(await screen.findByText('Kapandı')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Kaydet/ })).not.toBeInTheDocument();
    act(() => window.history.pushState(null, '', '/access-reviews'));
    expect(await screen.findByRole('button', { name: 'Kaydet (1)' })).toBeInTheDocument();
  });

  it('offers no removal in a trial', async () => {
    open([review({ dryRun: true, counts: { ...NONE, remove: 3 } })]);
    expect(await screen.findByText('Deneme: kararlar kimseyi çıkarmaz.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /uygula/ })).not.toBeInTheDocument();
  });

  it('reads a closed review without a button, and why some were kept', async () => {
    open(
      [review({ status: 'closed', closedAt: inDays(-1), pending: 0 })],
      [
        person('a', 'Ada', { gone: true, decision: 'remove', outcome: 'removed' }),
        person('b', 'Bora', { decision: 'remove', outcome: 'skipped_added_again' }),
      ],
    );
    expect(await screen.findByText('Çıkarıldı')).toBeInTheDocument();
    expect(
      screen.getByText('Çıkarılmadı: Kişi karardan sonra yeniden eklendi.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Bora K' })).not.toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  });

  it('shows the counts alone once the items are deleted', async () => {
    const old = { status: 'closed' as const, closedAt: inDays(-40), pending: 0, targets: [] };
    open(
      [
        review({
          ...old,
          counts: NONE,
          summary: { targets: [weblab({ keep: 5, removed: 2, undecidedTwice: true })] },
        }),
      ],
      [],
      READER,
    );
    expect(await screen.findByText(/İki dönemdir yanıtsız/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'WEBLAB' })).not.toBeInTheDocument();
    expect(api.items).not.toHaveBeenCalled();
  });

  it('tells a Leader that an old review is deleted', async () => {
    open([review({ status: 'closed', closedAt: inDays(-40), pending: 0, targets: [] })]);
    expect(await screen.findByText('Bu dönemin kayıtları silindi')).toBeInTheDocument();
  });

  it('starts a manual review once its days hold', async () => {
    const user = userEvent.setup();
    open([], [], WRITER);
    expect(await screen.findByText('Henüz gözden geçirme yok')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Gözden geçirme başlat' }));
    const drawer = await screen.findByRole('dialog', { name: 'Gözden geçirme başlat' });
    await user.click(within(drawer).getByRole('button', { name: 'Başlat' }));
    expect(within(drawer).getByRole('alert')).toHaveTextContent('Başlangıç ve son günü seç.');
    expect(api.start).not.toHaveBeenCalled();
  });

  it.each([
    [true, 1],
    [false, 0],
    [undefined, 0],
  ])('says in the form that the review would be a trial (%s)', async (trial, shown) => {
    const user = userEvent.setup();
    open([], [], { ...WRITER, features: { accessReviews: true, accessReviewsTrial: trial } });
    await user.click(await screen.findByRole('button', { name: 'Gözden geçirme başlat' }));
    const drawer = await screen.findByRole('dialog', { name: 'Gözden geçirme başlat' });
    expect(within(drawer).queryAllByText('Bu dönem deneme olur; kimse çıkarılmaz.')).toHaveLength(
      shown,
    );
  });

  it('starts a manual review with its days and scopes', async () => {
    const user = userEvent.setup();
    open([], [], WRITER);
    await user.click(await screen.findByRole('button', { name: 'Gözden geçirme başlat' }));
    const drawer = await screen.findByRole('dialog', { name: 'Gözden geçirme başlat' });
    const today = todayInTurkey();
    const last = addDays(today, 9);
    await user.type(within(drawer).getByRole('textbox', { name: 'Son gün' }), formatDay(last));
    await user.click(within(drawer).getByRole('checkbox', { name: 'ADMIN üyeliği' }));
    const started = review({ kind: 'manual', status: 'opening', openedAt: null, targets: [] });
    api.start.mockResolvedValue(started);
    api.list.mockResolvedValue([started]);
    await user.click(within(drawer).getByRole('button', { name: 'Başlat' }));
    expect(await screen.findByText('Gözden geçirme başlatıldı')).toBeInTheDocument();
    expect(api.start).toHaveBeenCalledWith({
      opensAt: today,
      closesAt: last,
      scopes: ['team_member', 'role_group', 'app_assignment'],
    });
    expect(await screen.findByText('Hazırlanıyor')).toBeInTheDocument();
  });

  it('leaves no old failure behind once a retry reads', async () => {
    const user = userEvent.setup();
    api.list.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    open([review()]);
    await user.click(await screen.findByRole('button', { name: /dene/i }));
    expect(await screen.findByText('Ada K')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('is closed while core serves no reviews', async () => {
    capabilities = { status: 'ready', data: WRITER };
    api.list.mockRejectedValue(new ProblemError(404, 'Not Found'));
    render(<AccessReviewsPage />);
    expect(await screen.findByText('Erişim gözden geçirme kapalı')).toBeInTheDocument();
  });

  it('shows no access to whoever answers no Team', async () => {
    capabilities = { status: 'ready', data: { can: {} } };
    api.list.mockRejectedValue(new ProblemError(403, 'Forbidden', { code: 'forbidden' }));
    render(<AccessReviewsPage />);
    expect(await screen.findByRole('heading', { level: 1 })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Yenile' })).not.toBeInTheDocument();
  });
});
