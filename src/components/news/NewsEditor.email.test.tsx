import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import NewsRecordPage from '@/app/(authorized)/(panel)/news/[id]/page';
import NewNewsPage from '@/app/(authorized)/(panel)/news/new/page';
import { AUTOSAVE_DELAY_MS } from '@/components/news/NewsEditor';
import { ProblemError } from '@/lib/api/core';
import {
  newsApi,
  type NewsCapabilities,
  type NewsEmail,
  type NewsEmailCount,
  type NewsEmailSend,
  type NewsVersion,
  type NewsView,
} from '@/lib/api/news';
import type { CapabilitiesState } from '@/lib/capabilities-context';
import { CONFIRM_STALL_MS, STALLED_TEXT } from '@/lib/ui/use-confirm';

const ID = '11111111-2222-3333-4444-555555555555';
let capabilities: CapabilitiesState;
const mockTeams = jest.fn();

jest.mock('next/navigation', () => ({
  useRouter: () => ({ replace: jest.fn(), push: jest.fn() }),
  useParams: () => ({ id: '11111111-2222-3333-4444-555555555555' }),
  usePathname: () => '/news/11111111-2222-3333-4444-555555555555',
  useSearchParams: () => new URLSearchParams(),
}));
jest.mock('@/context/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'me', groups: [], roles: [] } }),
}));
jest.mock('@/lib/capabilities-context', () => ({ useCapabilities: () => capabilities }));
jest.mock('@/lib/api/news', () => ({
  ...jest.requireActual('@/lib/api/news'),
  newsApi: {
    get: jest.fn(),
    create: jest.fn(),
    patchDraft: jest.fn(),
    submit: jest.fn(),
    withdraw: jest.fn(),
    forward: jest.fn(),
    approve: jest.fn(),
    unpublish: jest.fn(),
    archive: jest.fn(),
    restrict: jest.fn(),
    emailCount: jest.fn(),
    emailTest: jest.fn(),
    featured: jest.fn(),
    surfaces: jest.fn(),
  },
}));
jest.mock('@/lib/api/media', () => ({
  mediaApi: { get: jest.fn().mockRejectedValue(new Error('not needed')) },
}));
jest.mock('@/components/news/use-news-options', () => ({
  relatedTeamOptions: () => mockTeams(),
  useNewsOptions: () => ({
    events: [],
    seasons: [],
    teams: [
      { id: 'g-airlab', code: 'AIRLAB', label: 'Yapay Zekâ' },
      { id: 'g-web', code: 'WEBLAB', label: 'Web' },
    ],
  }),
}));
jest.mock('@/components/news/RichTextEditor', () => ({
  RichTextEditor: ({ label }: { label: string }) => <textarea aria-label={label} />,
  RichTextView: () => <div />,
}));

const api = newsApi as jest.Mocked<typeof newsApi>;
const AIRLAB = {
  id: 'g-airlab',
  code: 'AIRLAB',
  path: '/UYELER/ARGE/AIRLAB',
  displayName: { tr: 'Yapay Zekâ' },
};
const YK = { canApprove: true, canManage: true, canReadAll: true };
const EMAIL_ON = { enabled: true, summary: false };

function caps(over: Partial<NewsCapabilities> = {}): CapabilitiesState {
  return {
    status: 'ready',
    data: {
      news: {
        mode: 'on',
        writableTeams: [{ ...AIRLAB, basis: 'leader' }],
        reviewTeams: [AIRLAB],
        canApprove: false,
        canManage: false,
        canReadAll: false,
        surfaces: [{ key: 'ana-site', name: 'Ana site' }],
        email: EMAIL_ON,
        ...over,
      },
    },
  };
}

const version = (over: Partial<NewsVersion> = {}): NewsVersion => ({
  id: 'v1',
  newsId: ID,
  number: 1,
  state: 'draft',
  createdAt: '2026-12-01T10:00:00Z',
  updatedAt: '2026-12-01T10:00:00Z',
  title: 'Hackathon sonuçları',
  summary: 'Kazananlar belli oldu',
  body: '<p>Metin</p>',
  bodyImages: [],
  cover: null,
  gallery: [],
  attachments: [],
  links: [],
  cta: null,
  eventId: null,
  seasonId: null,
  formUrl: null,
  relatedTeamIds: [],
  tags: [],
  surfaces: ['ana-site'],
  publishAt: null,
  expiresAt: null,
  featuredUntil: null,
  seo: null,
  credits: '',
  changeNote: '',
  email: null,
  ...over,
});

const record = (over: Partial<NewsView> = {}): NewsView => ({
  id: ID,
  kind: 'haber',
  ownerTeamId: AIRLAB.id,
  ownerTeam: AIRLAB,
  slug: null,
  source: 'panel',
  createdAt: '2026-12-01T10:00:00Z',
  updatedAt: '2026-12-01T10:00:00Z',
  revision: 4,
  draft: version(),
  pending: null,
  live: null,
  inscribed: { state: 'none' },
  state: 'draft',
  publication: 'none',
  can: { read: true, write: true, submit: true },
  ...over,
});

const email = (over: Partial<NewsEmail> = {}): NewsEmail => ({
  requested: true,
  audience: { teamIds: ['g-airlab'] },
  format: 'full',
  commercialContentAbsent: true,
  ...over,
});

const count = (over: Partial<NewsEmailCount> = {}): NewsEmailCount => ({
  audience: { teamIds: ['g-airlab'] },
  counts: { members: 42, followers: 0, total: 42 },
  skipped: { optedOut: 3 },
  format: 'full',
  sentFormat: 'full',
  alreadySent: false,
  ...over,
});

const send = (over: Partial<NewsEmailSend> = {}): NewsEmailSend => ({
  versionNumber: 1,
  state: 'sent',
  audience: { all: true },
  format: 'full',
  createdAt: '2026-12-10T10:00:00Z',
  ...over,
});

const refusal = (status: number, code: string, fields = {}) =>
  new ProblemError(status, 'x', { code, fields });
const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
const pass = (ms: number) => act(async () => void jest.advanceTimersByTime(ms));
const rest = () => pass(AUTOSAVE_DELAY_MS + 50);
const never = () => new Promise<never>(() => undefined);
const emailBox = () => screen.findByRole('checkbox', { name: 'E-postayla da gönder' });

beforeAll(() => {
  if (!('PointerEvent' in window)) {
    Object.defineProperty(window, 'PointerEvent', { value: MouseEvent, configurable: true });
  }
});

beforeEach(() => {
  jest.resetAllMocks();
  jest.useFakeTimers();
  capabilities = caps();
  mockTeams.mockResolvedValue([
    { id: 'g-airlab', code: 'AIRLAB', label: 'Yapay Zekâ' },
    { id: 'g-web', code: 'WEBLAB', label: 'Web' },
  ]);
  api.get.mockResolvedValue(record());
  api.patchDraft.mockImplementation(async (_id, revision) => record({ revision: revision + 1 }));
  api.emailCount.mockResolvedValue(count());
});
afterEach(() => jest.useRealTimers());

describe('the switch off', () => {
  it.each([
    ['an older core', undefined],
    ['off in core', { enabled: false, summary: false }],
  ])('%s: the editor draws nothing of it and writes no `email`', async (_name, mail) => {
    capabilities = caps({ email: mail });
    api.get.mockResolvedValue(record({ draft: version({ email: email() }) }));
    render(<NewsRecordPage />);
    await user.type(await screen.findByLabelText('Başlık'), '!');
    await rest();
    expect(screen.queryByRole('checkbox', { name: 'E-postayla da gönder' })).toBeNull();
    expect(api.patchDraft).toHaveBeenCalledWith(ID, 4, { title: 'Hackathon sonuçları!' });
    expect(api.emailCount).not.toHaveBeenCalled();
  });

  it('approves as before', async () => {
    capabilities = caps({ ...YK, email: undefined });
    api.get.mockResolvedValue(waiting());
    api.approve.mockResolvedValue(record());
    render(<NewsRecordPage />);
    const dialog = await ask('Onayla');
    expect(within(dialog).queryByRole('radio')).toBeNull();
    await user.click(within(dialog).getByRole('button', { name: 'Onayla' }));
    await waitFor(() => expect(api.approve).toHaveBeenCalledWith(ID, { versionId: 'v2' }));
  });

  it('a draft that asked before is sent on without it, once the person says so', async () => {
    capabilities = caps({ email: undefined });
    api.get.mockResolvedValue(record({ draft: version({ email: email() }) }));
    api.submit.mockRejectedValueOnce(refusal(409, 'news_email_off'));
    api.submit.mockResolvedValueOnce(record());
    render(<NewsRecordPage />);
    await user.click(await screen.findByRole('button', { name: 'Onaya sun' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'E-postasız gönderilsin mi?' });
    await user.click(within(dialog).getByRole('button', { name: 'Onaya sun' }));
    await waitFor(() => expect(api.submit).toHaveBeenLastCalledWith(ID, 5));
    expect(api.patchDraft).toHaveBeenCalledWith(ID, 4, { email: null });
  });
});

describe('the request in the editor', () => {
  it('a Leader chooses among their Teams, sees the count, and it is saved with the audience', async () => {
    render(<NewsRecordPage />);
    await user.click(await emailBox());
    await rest();
    // No audience yet: core would refuse the request, so nothing is sent
    expect(api.patchDraft).not.toHaveBeenCalled();
    expect(screen.getByText('Seçmeden e-posta isteği kaydedilmez.')).toBeInTheDocument();
    expect(screen.queryByRole('radio', { name: 'Kayıtlı herkes' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Onaya sun' }));
    expect(await screen.findByText(/E-postanın kime gideceğini seç\./)).toBeInTheDocument();
    expect(api.submit).not.toHaveBeenCalled();

    await user.click(screen.getByRole('combobox', { name: 'E-postanın gideceği ekipler' }));
    expect(screen.queryByRole('option', { name: 'Web' })).toBeNull();
    await user.click(await screen.findByRole('option', { name: 'Yapay Zekâ' }));
    await rest();
    expect(api.emailCount).toHaveBeenCalledWith(ID, 'latest', { teamIds: ['g-airlab'] });
    expect(await screen.findByText('42 kişi (3 kişi e-posta almıyor)')).toBeInTheDocument();
    expect(api.patchDraft).toHaveBeenCalledWith(ID, 4, {
      email: {
        requested: true,
        audience: { all: false, teamIds: ['g-airlab'] },
        format: 'summary',
        subject: null,
        preheader: null,
        commercialContentAbsent: false,
      },
    });
    expect(screen.getByText('Özet şu an gönderilemiyor; tam metin gider.')).toBeInTheDocument();
  });

  it('YK may choose every member', async () => {
    capabilities = caps(YK);
    render(<NewsRecordPage />);
    await user.click(await emailBox());
    await user.click(screen.getByRole('radio', { name: 'Kayıtlı herkes' }));
    await user.click(screen.getByRole('checkbox', { name: /asıl amacı tanıtım değildir/ }));
    await rest();
    expect(api.emailCount).toHaveBeenCalledWith(ID, 'latest', { all: true });
    expect(api.patchDraft.mock.calls.at(-1)?.[2].email).toMatchObject({
      audience: { all: true, teamIds: null },
      commercialContentAbsent: true,
    });
  });

  describe('the year’s members', () => {
    const YEAR = { seasonId: 's-now', label: '2026–2027' };
    const year = { yearMembers: true, seasonId: 's-now' };
    const offered = (yearMembers: typeof YEAR | null | undefined, over = {}) =>
      caps({ ...over, email: { ...EMAIL_ON, yearMembers } });
    const option = () => screen.queryByRole('radio', { name: /yılı üyeleri$/ });

    it('YK chooses them, sees how many opened no account yet, and may go back to everyone', async () => {
      capabilities = offered(YEAR, YK);
      api.emailCount.mockResolvedValue(
        count({
          audience: year,
          year: YEAR,
          counts: { members: 42, followers: 0, withoutAccount: 5, total: 47 },
          skipped: { optedOut: 3, noAccount: 0 },
        }),
      );
      render(<NewsRecordPage />);
      await user.click(await emailBox());
      await user.click(screen.getByRole('radio', { name: '2026–2027 yılı üyeleri' }));
      await rest();
      expect(api.emailCount).toHaveBeenLastCalledWith(ID, 'latest', year);
      expect(api.patchDraft.mock.calls.at(-1)?.[2].email?.audience).toEqual({
        all: false,
        teamIds: null,
        ...year,
      });
      expect(
        await screen.findByText(
          /47 kişi: 42 hesabı olan, 5 hesabını açmamış üye \(3 kişi e-posta almıyor\)/,
        ),
      ).toBeInTheDocument();
      expect(screen.queryByText(/almayacak/)).toBeNull();
      await user.click(screen.getByRole('radio', { name: 'Kayıtlı herkes' }));
      await rest();
      expect(api.emailCount).toHaveBeenLastCalledWith(ID, 'latest', { all: true });
      expect(api.patchDraft.mock.calls.at(-1)?.[2].email?.audience).toEqual({
        all: true,
        teamIds: null,
        yearMembers: null,
        seasonId: null,
      });
    });

    it.each([
      ['an older core', undefined],
      ['no year today', null],
    ])('%s: YK is not offered them', async (_name, yearMembers) => {
      capabilities = offered(yearMembers, YK);
      render(<NewsRecordPage />);
      await user.click(await emailBox());
      expect(screen.getByRole('radio', { name: 'Kayıtlı herkes' })).toBeInTheDocument();
      expect(option()).toBeNull();
    });

    it('a Leader is not offered them, and reads YK’s choice without sending it', async () => {
      capabilities = offered(null);
      api.get.mockResolvedValue(record({ draft: version({ email: email({ audience: year }) }) }));
      render(<NewsRecordPage />);
      expect(await emailBox()).toBeChecked();
      expect(option()).toBeNull();
      expect(
        screen.getByText('Yılın üyeleri seçili; onu yalnız YK gönderebilir.'),
      ).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'Onaya sun' }));
      expect(await screen.findByText(/Yılın üyelerine yalnız YK gönderebilir/)).toBeInTheDocument();
      expect(api.submit).not.toHaveBeenCalled();
      expect(api.patchDraft).not.toHaveBeenCalled();
    });

    it('a draft for everyone registered opens as it was saved', async () => {
      capabilities = offered(YEAR, YK);
      api.get.mockResolvedValue(
        record({ draft: version({ email: email({ audience: { all: true } }) }) }),
      );
      render(<NewsRecordPage />);
      expect(await screen.findByRole('radio', { name: 'Kayıtlı herkes' })).toBeChecked();
      expect(option()).not.toBeChecked();
      await rest();
      expect(api.patchDraft).not.toHaveBeenCalled();
    });

    it('a year that is not today’s is chosen again before it is sent', async () => {
      capabilities = offered({ seasonId: 's-next', label: '2027–2028' }, YK);
      api.get.mockResolvedValue(record({ draft: version({ email: email({ audience: year }) }) }));
      api.emailCount.mockRejectedValue(refusal(409, 'news_email_year_changed'));
      render(<NewsRecordPage />);
      expect(await emailBox()).toBeChecked();
      expect(option()).not.toBeChecked();
      await rest();
      expect(
        await screen.findByText(/Kitledeki yıl bugünün yılı değil; kitle yeniden seçilmeli\./),
      ).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'Onaya sun' }));
      expect(await screen.findByText(/kitleyi yeniden seç\./)).toBeInTheDocument();
      expect(api.submit).not.toHaveBeenCalled();
      expect(api.patchDraft).not.toHaveBeenCalled();
    });

    it('the approval names the year it was counted for', async () => {
      capabilities = offered(YEAR, YK);
      api.get.mockResolvedValue(waiting({ email: email({ audience: year }) }));
      api.emailCount.mockResolvedValue(count({ audience: year, year: YEAR }));
      render(<NewsRecordPage />);
      expect(await screen.findByRole('region', { name: 'Karar' })).toHaveTextContent(
        'E-posta istiyor: 2026–2027 yılı üyeleri · Tam metin',
      );
      const dialog = await ask('Onayla');
      await mailOffered(dialog);
      expect(within(dialog).getByText('2026–2027 yılı üyeleri')).toBeInTheDocument();
    });
  });

  it('a member asks without an audience, and unticking takes the request off', async () => {
    capabilities = caps({ writableTeams: [{ ...AIRLAB, basis: 'member' }], reviewTeams: [] });
    render(<NewsRecordPage />);
    await user.click(await emailBox());
    expect(screen.getByText('Kime gideceğini lider seçer.')).toBeInTheDocument();
    await rest();
    expect(api.patchDraft.mock.calls[0][2].email).toMatchObject({
      requested: true,
      audience: { all: false, teamIds: null },
    });
    expect(api.emailCount).not.toHaveBeenCalled();
    await user.click(await emailBox());
    await rest();
    expect(api.patchDraft).toHaveBeenLastCalledWith(ID, 5, { email: null });
  });

  describe('a member’s request without an audience, opened by who may choose one', () => {
    const asked = email({ audience: {} });

    it.each([
      ['their Leader', {}],
      ['YK', YK],
    ])('%s takes it off', async (_name, over) => {
      capabilities = caps(over);
      api.get.mockResolvedValue(record({ draft: version({ email: asked }) }));
      render(<NewsRecordPage />);
      expect(await emailBox()).toBeChecked();
      expect(screen.getByText('Kime gideceği seçilmedi.')).toBeInTheDocument();
      await user.click(await emailBox());
      await rest();
      expect(api.patchDraft).toHaveBeenCalledTimes(1);
      expect(api.patchDraft).toHaveBeenCalledWith(ID, 4, { email: null });
    });

    it('stays as it is while something else is changed, and gets its audience', async () => {
      api.get.mockResolvedValue(record({ draft: version({ email: asked }) }));
      render(<NewsRecordPage />);
      await user.type(await screen.findByLabelText('Başlık'), '!');
      await rest();
      expect(api.patchDraft).toHaveBeenLastCalledWith(ID, 4, { title: 'Hackathon sonuçları!' });
      await user.click(screen.getByRole('combobox', { name: 'E-postanın gideceği ekipler' }));
      await user.click(await screen.findByRole('option', { name: 'Yapay Zekâ' }));
      await rest();
      expect(api.patchDraft.mock.calls.at(-1)?.[2]).toMatchObject({
        email: { audience: { all: false, teamIds: ['g-airlab'] } },
      });
    });

    const passedOn = (over: Partial<NewsView> = {}) =>
      record({
        draft: null,
        pending: version({
          id: 'v2',
          state: 'in_review',
          email: asked,
          leaderEmail: email({ audience: { teamIds: ['g-airlab'] } }),
        }),
        pendingState: 'in_review',
        can: { read: true, write: true },
        ...over,
      });
    /** Whether leaving the page would be asked about. */
    const asksToLeave = () => {
      const event = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    };

    it('passed on: the Leader reads what they chose, has nothing to send and leaves freely', async () => {
      api.get.mockResolvedValue(passedOn());
      render(<NewsRecordPage />);
      expect(await emailBox()).toBeChecked();
      expect(screen.getByText(/^E-posta istiyor:/)).toHaveTextContent(
        'E-posta istiyor: Yapay Zekâ · Tam metin',
      );
      expect(screen.getByRole('button', { name: 'Onaya sun' })).toBeDisabled();
      expect(asksToLeave()).toBe(false);
      await rest();
      expect(api.patchDraft).not.toHaveBeenCalled();
      // Their own change of it is one: not saved until an audience is chosen
      await user.type(screen.getByLabelText('Konu'), 'K');
      expect(screen.getByText('Seçmeden e-posta isteği kaydedilmez.')).toBeInTheDocument();
      expect(asksToLeave()).toBe(true);
    });

    it('passed on: who only reads it sees the same line and leaves freely', async () => {
      api.get.mockResolvedValue(passedOn({ can: { read: true } }));
      render(<NewsRecordPage />);
      expect(await screen.findByText(/^E-posta istiyor:/)).toHaveTextContent('Yapay Zekâ');
      expect(asksToLeave()).toBe(false);
    });

    it('beside a new draft, the line says whose it is', async () => {
      api.get.mockResolvedValue(passedOn({ draft: version({ id: 'v3', number: 3 }) }));
      render(<NewsRecordPage />);
      expect(await screen.findByText('Onaydaki sürüm duruyor')).toBeInTheDocument();
      expect(screen.getAllByText(/^E-posta istiyor:/)).toHaveLength(1);
    });
  });

  it('a version approved for later shows YK’s decision, not what was asked', async () => {
    const approved = (over: Partial<NewsVersion>) =>
      record({
        draft: null,
        pending: version({
          state: 'approved',
          approval: 'approved',
          email: email(),
          leaderEmail: email(),
          ...over,
        }),
        pendingState: 'approved',
        can: { read: true },
      });
    api.get.mockResolvedValue(approved({ approvedEmail: email({ audience: { all: true } }) }));
    const { unmount } = render(<NewsRecordPage />);
    expect(await screen.findByText(/^Onaylanan e-posta:/)).toHaveTextContent('Kayıtlı herkes');
    unmount();
    api.get.mockResolvedValue(approved({}));
    render(<NewsRecordPage />);
    expect(await screen.findByText('Kazananlar belli oldu')).toBeInTheDocument();
    expect(screen.queryByText(/^(Onaylanan e-posta|E-posta istiyor):/)).toBeNull();
  });

  it('counts an audience core holds as the version’s own, a changed one by name', async () => {
    const held = { teamIds: ['g-web', 'g-airlab'] };
    api.get.mockResolvedValue(record({ draft: version({ email: email({ audience: held }) }) }));
    api.emailCount.mockResolvedValue(count({ audience: held }));
    capabilities = caps(YK);
    render(<NewsRecordPage />);
    expect(await emailBox()).toBeChecked();
    await pass(310);
    expect(api.emailCount.mock.calls).toEqual([[ID, 'latest']]);
    await user.click(screen.getByRole('radio', { name: 'Kayıtlı herkes' }));
    await pass(310);
    expect(api.emailCount).toHaveBeenLastCalledWith(ID, 'latest', { all: true });
  });

  it('counts by name when the version’s own is another audience by now', async () => {
    api.get.mockResolvedValue(record({ draft: version({ email: email() }) }));
    api.emailCount.mockResolvedValueOnce(count({ audience: { all: true } }));
    render(<NewsRecordPage />);
    expect(await emailBox()).toBeChecked();
    await pass(310);
    expect(api.emailCount).toHaveBeenLastCalledWith(ID, 'latest', { teamIds: ['g-airlab'] });
  });

  it('a request core refuses does not hold the rest of the draft back', async () => {
    capabilities = caps(YK);
    api.patchDraft.mockImplementation(async (_id, revision, patch) => {
      if (patch.email) throw refusal(409, 'news_email_already_sent', { field: 'email' });
      return record({ revision: revision + 1 });
    });
    render(<NewsRecordPage />);
    await user.click(await emailBox());
    await user.click(screen.getByRole('radio', { name: 'Kayıtlı herkes' }));
    await user.click(screen.getByRole('checkbox', { name: /asıl amacı tanıtım değildir/ }));
    await user.type(screen.getByLabelText('Başlık'), '!');
    await rest();
    expect(api.patchDraft).toHaveBeenLastCalledWith(ID, 4, { title: 'Hackathon sonuçları!' });
    expect(
      await screen.findByText('E-posta bu kitleye gitmiş ya da gitmek üzere.'),
    ).toBeInTheDocument();
    // The refused one is not sent again with the next change, and the draft is not submitted
    await user.type(screen.getByLabelText('Başlık'), '?');
    await rest();
    expect(api.patchDraft).toHaveBeenCalledTimes(3);
    await user.click(screen.getByRole('button', { name: 'Onaya sun' }));
    expect(api.submit).not.toHaveBeenCalled();
    // Without it, the draft goes
    api.submit.mockResolvedValue(record());
    await user.click(await emailBox());
    await user.click(screen.getByRole('button', { name: 'Onaya sun' }));
    await waitFor(() => expect(api.submit).toHaveBeenCalledWith(ID, 6));
  });

  it('a new draft over the published version asks for no e-mail', async () => {
    api.get.mockResolvedValue(
      record({
        draft: null,
        live: version({ state: 'live', approval: 'approved', email: email() }),
        publication: 'live',
      }),
    );
    render(<NewsRecordPage />);
    expect(await emailBox()).not.toBeChecked();
    await rest();
    expect(api.patchDraft).not.toHaveBeenCalled();
  });

  it('a new record is created with its request', async () => {
    capabilities = caps({ writableTeams: [{ ...AIRLAB, basis: 'member' }], reviewTeams: [] });
    api.create.mockResolvedValue(record({ revision: 1 }));
    render(<NewNewsPage />);
    await user.type(screen.getByLabelText('Başlık'), 'Yeni');
    await rest();
    expect(api.create.mock.calls[0][0]).not.toHaveProperty('email');
    await user.click(await emailBox());
    await rest();
    expect(api.patchDraft.mock.calls[0][2]).toHaveProperty('email.requested', true);
  });

  it('sends one test to the person, what was typed saved first; its limit is said', async () => {
    api.get.mockResolvedValue(record({ draft: version({ email: email() }) }));
    let answer: (value: { sentTo: string; sentFormat: 'full' }) => void = () => undefined;
    api.emailTest.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    render(<NewsRecordPage />);
    await user.type(await screen.findByLabelText('Konu'), 'K');
    const button = screen.getByRole('button', { name: 'Bana deneme gönder' });
    await user.dblClick(button);
    await waitFor(() => expect(api.emailTest).toHaveBeenCalledWith(ID, 'latest'));
    expect(api.patchDraft.mock.calls[0][2]).toHaveProperty('email.subject', 'K');
    await act(async () => answer({ sentTo: 'ben@example.com', sentFormat: 'full' }));
    expect(screen.getByText('ben@example.com adresine gönderildi.')).toBeInTheDocument();
    expect(api.emailTest).toHaveBeenCalledTimes(1);
    api.emailTest.mockRejectedValueOnce(refusal(429, 'news_email_test_limit'));
    await user.click(button);
    expect(await screen.findByText(/en çok 3 deneme/)).toBeInTheDocument();
  });
});

/** A version waiting for YK that asks for an e-mail. */
function waiting(over: Partial<NewsVersion> = {}): NewsView {
  return record({
    draft: null,
    pending: version({ id: 'v2', number: 2, state: 'in_review', email: email(), ...over }),
    state: 'in_review',
    pendingState: 'in_review',
    can: { read: true, write: true, decide: true, approve: true },
  });
}

async function ask(name: string) {
  const panel = await screen.findByRole('region', { name: 'Karar' });
  await user.click(within(panel).getByRole('button', { name }));
  return screen.findByRole('alertdialog');
}

const mailChoice = (dialog: HTMLElement) =>
  within(dialog).getByRole('radio', { name: 'E-postayla yayınla' });

/** Core counted the audience and its Teams have names: the mail may be chosen. */
async function mailOffered(dialog: HTMLElement) {
  await waitFor(() => expect(mailChoice(dialog)).not.toHaveAttribute('aria-disabled'));
  return mailChoice(dialog);
}

describe('YK’s answer', () => {
  beforeEach(() => {
    capabilities = caps(YK);
    api.get.mockResolvedValue(waiting());
    api.approve.mockResolvedValue(record());
  });

  it('shows the audience, the format, the subject and the count, and asks before it approves', async () => {
    api.get.mockResolvedValue(
      waiting({ email: email({ subject: 'Kazananlar', format: 'summary' }) }),
    );
    api.emailCount.mockResolvedValue(count({ format: 'summary' }));
    render(<NewsRecordPage />);
    expect(await screen.findByRole('region', { name: 'Karar' })).toHaveTextContent(
      'E-posta istiyor: Yapay Zekâ · Tam metin (özet şu an gönderilemiyor)',
    );
    const dialog = await ask('Onayla');
    await mailOffered(dialog);
    expect(api.emailCount).toHaveBeenCalledWith(ID, 'pending', undefined);
    for (const text of [
      'Yapay Zekâ',
      '42 kişi (3 kişi e-posta almıyor)',
      'Kazananlar',
      'Tam metin (özet şu an gönderilemiyor)',
    ])
      expect(within(dialog).getByText(text)).toBeInTheDocument();
    // Nothing is chosen beforehand, and nothing goes without an answer
    for (const radio of within(dialog).getAllByRole('radio')) expect(radio).not.toBeChecked();
    await user.click(within(dialog).getByRole('button', { name: 'Onayla' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('E-posta için karar ver');
    expect(api.approve).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole('radio', { name: 'E-postayla yayınla' }));
    await user.dblClick(within(dialog).getByRole('button', { name: 'Onayla' }));
    await waitFor(() =>
      expect(api.approve).toHaveBeenCalledWith(ID, { versionId: 'v2', email: { approved: true } }),
    );
    expect(api.approve).toHaveBeenCalledTimes(1);
  });

  it('decides on the request as the Leader passed it on', async () => {
    api.get.mockResolvedValue(
      waiting({
        email: email({ audience: {} }),
        leaderEmail: email({ audience: { teamIds: ['g-web'] } }),
      }),
    );
    api.emailCount.mockResolvedValue(count({ audience: { teamIds: ['g-web'] } }));
    render(<NewsRecordPage />);
    const dialog = await ask('Onayla');
    await mailOffered(dialog);
    expect(within(dialog).getByText('Web')).toBeInTheDocument();
  });

  it('names the Teams as core does when the panel cannot read them', async () => {
    mockTeams.mockResolvedValue([]);
    const audience = { teamIds: ['g-far'] };
    api.get.mockResolvedValue({
      ...waiting({ email: email({ audience }) }),
      emailTeams: { 'g-far': { id: 'g-far', code: 'FARLAB', path: '/x/FARLAB' } },
    });
    api.emailCount.mockResolvedValue(count({ audience }));
    render(<NewsRecordPage />);
    expect(await screen.findByText(/^E-posta istiyor:/)).toHaveTextContent('FARLAB');
    const dialog = await ask('Onayla');
    await mailOffered(dialog);
    expect(within(dialog).getByText('FARLAB')).toBeInTheDocument();
  });

  it('says of the count that who had the News already may be in it', async () => {
    const hadIt = /daha önce alanlar da olabilir; onlara yeniden gitmez/;
    api.get.mockResolvedValue({ ...waiting(), emailSends: [send({ audience: { all: true } })] });
    const { unmount } = render(<NewsRecordPage />);
    const dialog = await ask('Onayla');
    await mailOffered(dialog);
    expect(within(dialog).getByText(hadIt)).toBeInTheDocument();
    unmount();
    api.get.mockResolvedValue(waiting());
    render(<NewsRecordPage />);
    const first = await ask('Onayla');
    await mailOffered(first);
    expect(within(first).queryByText(hadIt)).toBeNull();
  });

  it('without the mail is an answer too, and needs no count', async () => {
    api.emailCount.mockImplementation(never);
    render(<NewsRecordPage />);
    const dialog = await ask('Onayla');
    await pass(60_000);
    // The count never came: only without the mail
    expect(within(dialog).getByText('Sayılıyor…')).toBeInTheDocument();
    expect(mailChoice(dialog)).toHaveAttribute('aria-disabled', 'true');
    await user.click(within(dialog).getByRole('radio', { name: 'Postasız yayınla' }));
    await user.click(within(dialog).getByRole('button', { name: 'Onayla' }));
    await waitFor(() =>
      expect(api.approve).toHaveBeenCalledWith(ID, { versionId: 'v2', email: { approved: false } }),
    );
  });

  it.each([
    [
      'the count fails',
      () => api.emailCount.mockRejectedValue(refusal(503, 'news_email_unavailable')),
    ],
    ['the audience had it', () => api.emailCount.mockResolvedValue(count({ alreadySent: true }))],
    [
      'nobody would get it',
      () =>
        api.emailCount.mockResolvedValue(count({ counts: { members: 0, followers: 0, total: 0 } })),
    ],
    [
      'the count is of another audience',
      () => api.emailCount.mockResolvedValue(count({ audience: { all: true } })),
    ],
    ['a Team has no name', () => mockTeams.mockResolvedValue([])],
  ])('does not offer the mail when %s', async (_name, arrange) => {
    arrange();
    render(<NewsRecordPage />);
    const dialog = await ask('Onayla');
    await waitFor(() => expect(within(dialog).queryByText(/Sayılıyor|Yükleniyor/)).toBeNull());
    expect(api.emailCount).toHaveBeenCalled();
    expect(mailChoice(dialog)).toHaveAttribute('aria-disabled', 'true');
    expect(within(dialog).getByRole('radio', { name: 'Postasız yayınla' })).not.toHaveAttribute(
      'aria-disabled',
    );
  });

  it('reads a failed count again', async () => {
    api.emailCount.mockRejectedValueOnce(refusal(503, 'directory_unavailable'));
    render(<NewsRecordPage />);
    const dialog = await ask('Onayla');
    await user.click(await within(dialog).findByRole('button', { name: 'Tekrar dene' }));
    expect(await within(dialog).findByText('42 kişi (3 kişi e-posta almıyor)')).toBeVisible();
    await mailOffered(dialog);
  });

  it.each([
    [409, 'news_version_changed', 'Bekleyen sürüm değişti. Güncel hâli yüklendi; yeniden bak.'],
    [409, 'news_not_pending', 'Bu sürüm için karar verilmiş. Güncel hâli yüklendi.'],
    [412, 'news_version_conflict', 'Bu kayıt başka bir yerde değişti. Yenileyip devam et.'],
  ])('a version that changed meanwhile (%i %s) is opened anew', async (status, code, text) => {
    api.approve.mockRejectedValue(refusal(status, code));
    render(<NewsRecordPage />);
    const dialog = await ask('Onayla');
    await user.click(await mailOffered(dialog));
    await user.click(within(dialog).getByRole('button', { name: 'Onayla' }));
    expect(await screen.findByText(text)).toBeInTheDocument();
    expect(api.get).toHaveBeenCalledTimes(2);
  });

  it.each([
    [422, 'news_email_decision_required', /kararın gönderilmedi/],
    [409, 'news_email_already_sent', /gitmiş ya da gitmek üzere/],
    [409, 'news_email_off', /E-posta gönderimi kapalı/],
  ])('says core’s refusal in the question (%i %s)', async (status, code, text) => {
    api.approve.mockRejectedValue(refusal(status, code));
    render(<NewsRecordPage />);
    const dialog = await ask('Onayla');
    await user.click(await mailOffered(dialog));
    await user.click(within(dialog).getByRole('button', { name: 'Onayla' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(text);
  });

  it('an approval without an answer lets the reader leave after a while', async () => {
    api.approve.mockImplementation(never);
    render(<NewsRecordPage />);
    const dialog = await ask('Onayla');
    await user.click(within(dialog).getByRole('radio', { name: 'Postasız yayınla' }));
    await user.click(within(dialog).getByRole('button', { name: 'Onayla' }));
    expect(within(dialog).getByRole('button', { name: 'Vazgeç' })).toBeDisabled();
    await pass(CONFIRM_STALL_MS + 10);
    expect(within(dialog).getByRole('alert')).toHaveTextContent(STALLED_TEXT);
    expect(within(dialog).getByRole('button', { name: 'Vazgeç' })).toBeEnabled();
    expect(api.approve).toHaveBeenCalledTimes(1);
  });

  it('says when core approved without the mail because it is off', async () => {
    api.approve.mockResolvedValue(
      record({ warnings: [{ code: 'news_email_off', field: 'email' }] }),
    );
    render(<NewsRecordPage />);
    const dialog = await ask('Onayla');
    await user.click(within(dialog).getByRole('radio', { name: 'Postasız yayınla' }));
    await user.click(within(dialog).getByRole('button', { name: 'Onayla' }));
    expect(await screen.findByText(/e-posta gitmeyecek/)).toBeInTheDocument();
  });

  it('a version that asks for none is approved without a word of it', async () => {
    api.get.mockResolvedValue(waiting({ email: null }));
    render(<NewsRecordPage />);
    const dialog = await ask('Onayla');
    expect(within(dialog).queryByRole('radio')).toBeNull();
    await user.click(within(dialog).getByRole('button', { name: 'Onayla' }));
    await waitFor(() => expect(api.approve).toHaveBeenCalledWith(ID, { versionId: 'v2' }));
  });
});

describe('the Leader passes a member’s request on', () => {
  const review = (mail: NewsEmail) =>
    record({
      draft: null,
      pending: version({ id: 'v3', state: 'leader_review', email: mail }),
      pendingState: 'leader_review',
      can: { read: true, write: true, forward: true, leaderReview: true },
    });

  it('with an audience they chose and saw counted', async () => {
    api.get.mockResolvedValue(review(email({ audience: {} })));
    api.forward.mockResolvedValue(record());
    render(<NewsRecordPage />);
    const dialog = await ask("YK'ya ilet");
    const go = within(dialog).getByRole('button', { name: "YK'ya ilet" });
    await user.click(go);
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'E-postanın kime gideceğini seç.',
    );
    // Teams they lead alone, never every member
    expect(within(dialog).queryByRole('radio')).toBeNull();
    await user.click(within(dialog).getByRole('combobox', { name: 'E-postanın gideceği ekipler' }));
    // The count does not come yet: it is not passed on unseen
    let answer: (value: NewsEmailCount) => void = () => undefined;
    api.emailCount.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    await user.click(await screen.findByRole('option', { name: 'Yapay Zekâ' }));
    await waitFor(() => expect(api.emailCount).toHaveBeenCalled());
    await user.click(go);
    await waitFor(() =>
      expect(within(dialog).getByRole('alert')).toHaveTextContent(
        'Kişi sayısı görünmeden iletilemez.',
      ),
    );
    expect(api.forward).not.toHaveBeenCalled();
    await act(async () => answer(count()));
    expect(await within(dialog).findByText('42 kişi (3 kişi e-posta almıyor)')).toBeVisible();
    expect(api.emailCount).toHaveBeenCalledWith(ID, 'pending', { teamIds: ['g-airlab'] });
    await user.click(go);
    await waitFor(() =>
      expect(api.forward).toHaveBeenCalledWith(ID, 'v3', undefined, { teamIds: ['g-airlab'] }),
    );
  });

  it('as it is when the version named its audience', async () => {
    api.get.mockResolvedValue(review(email({ audience: { all: true } })));
    api.emailCount.mockResolvedValue(count({ audience: { all: true } }));
    api.forward.mockResolvedValue(record());
    render(<NewsRecordPage />);
    const dialog = await ask("YK'ya ilet");
    await within(dialog).findByText('42 kişi (3 kişi e-posta almıyor)');
    // YK's audience, which the Leader may not ask about: only as the version's own
    expect(api.emailCount.mock.calls).toEqual([[ID, 'pending']]);
    await user.click(within(dialog).getByRole('button', { name: "YK'ya ilet" }));
    await waitFor(() => expect(api.forward).toHaveBeenCalledWith(ID, 'v3', undefined));
  });
});

describe('where the mail stands', () => {
  const live = (sends: NewsEmailSend[], over: Partial<NewsView> = {}) =>
    record({
      draft: null,
      live: version({ state: 'live', approval: 'approved' }),
      state: 'live',
      publication: 'live',
      can: { read: true, write: true, restrict: true, unpublish: true },
      emailSends: sends,
      ...over,
    });

  it('DK reads it, with its page in SkyNotify, and takes nothing back', async () => {
    capabilities = caps({ writableTeams: [], reviewTeams: [], canReadAll: true });
    api.get.mockResolvedValue(
      live([send({ taskId: 't1' }), send({ state: 'cancelled', maybeSent: true })], {
        can: { read: true },
      }),
    );
    render(<NewsRecordPage />);
    expect(await screen.findByRole('link', { name: /SkyNotify'da aç/ })).toHaveAttribute(
      'href',
      expect.stringContaining('/mail-tasks/show/t1'),
    );
    expect(screen.getByText(/gitmiş olabilir/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'E-postayı geri çek' })).toBeNull();
  });

  it('a Leader sees the state without a link they cannot open', async () => {
    api.get.mockResolvedValue(live([send({ taskId: 't1' })]));
    render(<NewsRecordPage />);
    expect(await screen.findByText('Gönderiliyor')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /SkyNotify/ })).toBeNull();
  });

  it('is kept through a save, whose answer does not carry it, and read again on request', async () => {
    api.get.mockResolvedValueOnce(live([send({ state: 'pending' })]));
    api.patchDraft.mockResolvedValue({ ...live([]), emailSends: undefined, revision: 5 });
    render(<NewsRecordPage />);
    await user.type(await screen.findByLabelText('Başlık'), '!');
    await rest();
    expect(api.patchDraft).toHaveBeenCalled();
    expect(screen.getByText("SkyNotify'a veriliyor.")).toBeInTheDocument();
    api.get.mockResolvedValueOnce(live([send({ state: 'sent' })]));
    await user.click(screen.getByRole('button', { name: 'Durumu yenile' }));
    expect(await screen.findByText('Gönderiliyor')).toBeInTheDocument();
    expect(screen.getByLabelText('Başlık')).toHaveValue('Hackathon sonuçları!');
    api.get.mockRejectedValueOnce(new ProblemError(503, 'x'));
    await user.click(screen.getByRole('button', { name: 'Durumu yenile' }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.getByText('Gönderiliyor')).toBeInTheDocument();
  });

  it('is taken back while it waits', async () => {
    api.get.mockResolvedValue(live([send({ state: 'waiting' })]));
    api.restrict.mockResolvedValue(live([]));
    render(<NewsRecordPage />);
    await user.click(await screen.findByRole('button', { name: 'E-postayı geri çek' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveTextContent('Haber yayında kalır, bekleyen e-posta gitmez.');
    await user.dblClick(within(dialog).getByRole('button', { name: 'E-postayı geri çek' }));
    await waitFor(() => expect(api.restrict).toHaveBeenCalledWith(ID, { withdrawEmail: true }));
    expect(api.restrict).toHaveBeenCalledTimes(1);
  });

  it('taking it back says what becomes of a version approved for later', async () => {
    api.get.mockResolvedValue(
      live([send({ state: 'waiting' })], {
        pending: version({ id: 'v4', state: 'approved', approval: 'approved' }),
        pendingState: 'approved',
      }),
    );
    render(<NewsRecordPage />);
    await user.click(await screen.findByRole('button', { name: 'E-postayı geri çek' }));
    expect(await screen.findByRole('alertdialog')).toHaveTextContent(
      "Zamanlanmış onay düşer; sürümü Geçmiş'ten geri alıp yeniden göndermen gerekir.",
    );
  });

  it('is not offered back while it is handed over, as core says, also after a save', async () => {
    const can = { read: true, write: true, restrict: true };
    api.get.mockResolvedValueOnce(
      live([send({ state: 'pending', sending: true })], { can: { ...can, withdrawEmail: false } }),
    );
    api.patchDraft.mockResolvedValue({ ...live([]), can, emailSends: undefined, revision: 5 });
    render(<NewsRecordPage />);
    expect(
      await screen.findByText("SkyNotify'a veriliyor; şu an geri çekilemez."),
    ).toBeInTheDocument();
    await user.type(screen.getByLabelText('Başlık'), '!');
    await rest();
    expect(api.patchDraft).toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'E-postayı geri çek' })).toBeNull();
    api.get.mockResolvedValueOnce(
      live([send({ state: 'pending' })], { can: { ...can, withdrawEmail: true } }),
    );
    await user.click(screen.getByRole('button', { name: 'Durumu yenile' }));
    expect(await screen.findByRole('button', { name: 'E-postayı geri çek' })).toBeInTheDocument();
  });

  it('says why it is too late: being handed over stays in the question, gone opens the record anew', async () => {
    api.get.mockResolvedValue(live([send({ state: 'pending' })]));
    api.restrict.mockRejectedValueOnce(refusal(409, 'news_email_sending'));
    api.restrict.mockRejectedValueOnce(refusal(409, 'news_email_already_sent'));
    render(<NewsRecordPage />);
    await user.click(await screen.findByRole('button', { name: 'E-postayı geri çek' }));
    const dialog = await screen.findByRole('alertdialog');
    const go = within(dialog).getByRole('button', { name: 'E-postayı geri çek' });
    await user.click(go);
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('geri çekilemez');
    await user.click(go);
    expect(await screen.findByText('E-posta gitmiş; geri çekilemez.')).toBeInTheDocument();
    expect(api.get).toHaveBeenCalledTimes(2);
  });

  it('taking the News off says a mail handed over does not stop', async () => {
    api.get.mockResolvedValue(live([send()]));
    render(<NewsRecordPage />);
    await user.click(await screen.findByRole('button', { name: 'Yayından kaldır' }));
    expect(await screen.findByRole('alertdialog')).toHaveTextContent(
      "SkyNotify'a verilen e-posta durmaz.",
    );
  });

  it('and so does the page of a News taken off', async () => {
    api.get.mockResolvedValue(live([send()], { publication: 'unpublished' }));
    render(<NewsRecordPage />);
    expect(await screen.findByText(/Haber yayında değil ama/)).toBeInTheDocument();
  });
});
