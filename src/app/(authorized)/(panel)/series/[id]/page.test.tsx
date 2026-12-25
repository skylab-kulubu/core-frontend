import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import SeriesPage from '@/app/(authorized)/(panel)/series/[id]/page';
import { ProblemError } from '@/lib/api/core';
import { seasonsApi } from '@/lib/api/seasons';
import { seriesApi, type Series } from '@/lib/api/series';
import { sceneTitle } from '@/test/error-scenes';
import { seriesFixture, seriesPage, seriesTable } from '@/test/series';

let mockSearch = '';
const mockPush = jest.fn();
const mockReplace = jest.fn();
jest.mock('next/navigation', () => ({
  useParams: () => ({ id: 's1' }),
  useRouter: () => ({ push: mockPush, replace: mockReplace }),
  usePathname: () => '/series/s1',
  useSearchParams: () => new URLSearchParams(mockSearch),
}));
jest.mock('@/lib/api/series', () => ({
  seriesApi: {
    get: jest.fn(),
    update: jest.fn(),
    setPeriods: jest.fn(),
    archive: jest.fn(),
    restore: jest.fn(),
    leaderboard: jest.fn(),
    hideName: jest.fn(),
    showName: jest.fn(),
  },
}));
jest.mock('@/lib/api/seasons', () => ({ seasonsApi: { list: jest.fn() } }));

// jsdom has no PointerEvent; base-ui's Switch and Radio send one on a click
beforeAll(() => {
  if (!('PointerEvent' in window)) {
    Object.defineProperty(window, 'PointerEvent', { value: MouseEvent, configurable: true });
  }
});

const api = seriesApi as jest.Mocked<typeof seriesApi>;
const READER = { manage: false, attach: false };
/** A member through the Team's setting: puts Competitions in, sets nothing up. */
const MEMBER = { manage: false, attach: true };
const refusal = (status: number, code: string, fields = {}) =>
  new ProblemError(status, 'x', { code, fields });
const changed = () => refusal(409, 'series_changed');

beforeEach(() => {
  jest.clearAllMocks();
  mockSearch = '';
  api.get.mockResolvedValue(seriesFixture());
  api.leaderboard.mockResolvedValue(seriesTable());
  (seasonsApi.list as jest.Mock).mockResolvedValue([
    { id: 'z1', name: '2026-2027', active: true, createdAt: '', updatedAt: '' },
  ]);
});

describe('A Series and who opens it', () => {
  it.each([
    ['who sets it up (YK, ADMIN, a Leader)', { manage: true, attach: true }, true],
    ['a member through the Team setting', MEMBER, false],
    ['DK', READER, false],
  ])('shows the table to %s; settings only to who sets it up', async (_, can, managed) => {
    api.get.mockResolvedValue(seriesFixture({ can }));
    // The address of a page that is not theirs opens the table
    mockSearch = managed ? '' : 'bolum=ayarlar';
    render(<SeriesPage />);
    expect(await screen.findByText('Ada Lovelace')).toBeInTheDocument();
    // The menu may be on the page twice, as the wide screen's and the phone's
    for (const name of [/^Ayarlar/, /^Dönemler/]) {
      expect(screen.queryAllByRole('link', { name }).length > 0).toBe(managed);
    }
    expect(screen.queryByRole('button', { name: 'Seriyi arşivle' })).toBeNull();
  });

  it('is not found when archived, and forbidden when core says so', async () => {
    api.get.mockRejectedValue(new ProblemError(404, 'Not Found'));
    const { unmount } = render(<SeriesPage />);
    expect(await screen.findByRole('heading', { name: sceneTitle('notFound') })).toBeVisible();
    unmount();
    api.get.mockRejectedValue(new ProblemError(403, 'Forbidden'));
    render(<SeriesPage />);
    expect(await screen.findByRole('heading', { name: sceneTitle('forbidden') })).toBeVisible();
  });
});

describe('Its page on the site', () => {
  const HREF = 'https://yildizskylab.com/seri/agc';
  const page = () => screen.findByRole('region', { name: 'Sitedeki sayfa' });

  it.each([
    ['who sets it up', { manage: true, attach: true }],
    ['who only reads', READER],
  ])('is given to %s while the Series is public: read, copied and opened', async (_, can) => {
    api.get.mockResolvedValue(seriesFixture({ can }));
    const user = userEvent.setup();
    render(<SeriesPage />);
    const site = within(await page());
    expect(site.getByText(HREF)).toBeInTheDocument();
    expect(site.getByRole('link', { name: 'Herkese açık sayfa' })).toHaveAttribute('href', HREF);
    await user.click(site.getByRole('button', { name: 'Bağlantıyı kopyala' }));
    expect(await navigator.clipboard.readText()).toBe(HREF);
  });

  it('is not there for one that is not public, and the line says why', async () => {
    api.get.mockResolvedValue(seriesFixture({ public: false }));
    render(<SeriesPage />);
    const site = await page();
    expect(site).toHaveTextContent(/^Sitede görünmüyor: "Herkese açık" kapalı\.$/);
    expect(within(site).queryByRole('link')).toBeNull();
    expect(within(site).queryByRole('button')).toBeNull();
  });

  it.each([
    ['public_pages_off', 'Sitede henüz görünmüyor: yarışma sayfaları kapalı.'],
    ['archived', 'Sitede görünmüyor: seri arşivde.'],
    // One that core says and this panel does not know yet
    ['season_hidden', 'Sitede görünmüyor.'],
    [null, 'Sitede görünmüyor.'],
  ])('is not given for a public Series that core does not show: %s', async (reason, text) => {
    api.get.mockResolvedValue(seriesFixture({ publicPage: { audience: 'nobody', reason } }));
    render(<SeriesPage />);
    const site = await page();
    expect(site.textContent).toBe(text);
    expect(within(site).queryByRole('link')).toBeNull();
    expect(within(site).queryByRole('button')).toBeNull();
  });

  it('goes by `public` over a core that gives no publicPage', async () => {
    api.get.mockResolvedValue(seriesFixture({ publicPage: undefined }));
    const { unmount } = render(<SeriesPage />);
    expect(within(await page()).getByText(HREF)).toBeInTheDocument();
    unmount();
    api.get.mockResolvedValue(seriesFixture({ public: false, publicPage: undefined }));
    render(<SeriesPage />);
    expect((await page()).textContent).toBe('Sitede görünmüyor: "Herkese açık" kapalı.');
  });

  it.each([
    [true, HREF],
    [false, 'Sitede henüz görünmüyor: yarışma sayfaları kapalı.'],
  ])('is as the saved setting’s answer has it, the site’s pages on: %s', async (pagesOn, text) => {
    api.get.mockResolvedValue(seriesFixture({ public: false }));
    api.update.mockResolvedValue(
      seriesFixture({ public: true, publicPage: seriesPage({ public: true }, pagesOn) }),
    );
    mockSearch = 'bolum=ayarlar';
    const user = userEvent.setup();
    const { rerender } = render(<SeriesPage />);
    await user.click(await screen.findByRole('switch', { name: /^Herkese açık/ }));
    await user.click(screen.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(api.update).toHaveBeenCalledWith('s1', { public: true }));
    expect(await screen.findAllByText('Seri kaydedildi')).not.toHaveLength(0);
    mockSearch = '';
    rerender(<SeriesPage />);
    expect(within(await page()).getByText(text)).toBeInTheDocument();
    expect(api.get).toHaveBeenCalledTimes(1);
  });

  it.each(['slug', 'public'])('is not drawn over a core that gives no %s', async (field) => {
    api.get.mockResolvedValue(seriesFixture({ [field]: undefined, publicPage: undefined }));
    render(<SeriesPage />);
    expect(await screen.findByText('Ada Lovelace')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Sitedeki sayfa' })).toBeNull();
  });
});

describe('Its table', () => {
  it('has the names as core gives them, the totals, and the Competitions it counts', async () => {
    render(<SeriesPage />);
    const first = (await screen.findByText('Ada Lovelace')).closest('[role="row"]')!;
    expect(first).toHaveTextContent('140,5');
    expect(first).toHaveTextContent('3');
    expect(screen.getByText('Adı gizli yarışmacı')).toBeInTheDocument();
    expect(
      screen.getByText(
        'Adı tek yarışmada gizlenen ya da hesabı silinen kişi her yarışma için ayrı satırdır.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Hafta 1' })).toHaveAttribute(
      'href',
      '/events/e1/competition?yarisma=c1',
    );
    const closed = screen.getByRole('link', { name: 'Hafta 2' }).closest('li')!;
    expect(closed).toHaveTextContent('Sonucu herkese kapalı');
  });

  describe('a name hidden in the whole Series', () => {
    const HIDER = { manage: true, attach: true, hideNames: true };
    const [ada, gone] = seriesTable().rows;
    const table = (hidden: boolean) =>
      seriesTable({
        rows: [
          { ...ada, entrantId: 'n1', nameHiddenInSeries: hidden },
          { ...gone, entrantId: 'n2', nameHiddenInSeries: false },
        ],
      });
    const menuOf = (name: string) => screen.findByRole('button', { name: `${name}: eylemler` });

    it('is hidden after asking and shown again, the row marked and read again', async () => {
      const user = userEvent.setup();
      api.get.mockResolvedValue(seriesFixture({ can: HIDER }));
      api.leaderboard.mockResolvedValue(table(false));
      render(<SeriesPage />);
      await user.click(await menuOf('Ada Lovelace'));
      await user.click(await screen.findByRole('menuitem', { name: 'Adını gizle…' }));
      const ask = await screen.findByRole('alertdialog', {
        name: 'Ada Lovelace: adı seride gizlensin mi?',
      });
      expect(ask).toHaveTextContent(
        'Serinin ilan edilmiş ve edilecek bütün sonuçlarında ve herkese açık tablosunda "Gizli yarışmacı" yazar. Burada görünmeye devam eder; yeniden gösterebilirsin.',
      );
      // No reason is asked for here
      expect(within(ask).queryByRole('textbox')).toBeNull();
      expect(api.hideName).not.toHaveBeenCalled();
      api.hideName.mockResolvedValue(undefined);
      api.leaderboard.mockResolvedValue(table(true));
      await user.click(within(ask).getByRole('button', { name: 'Adı gizle' }));
      expect(await screen.findByText('Ada Lovelace: adı seride gizlendi')).toBeInTheDocument();
      expect(api.hideName).toHaveBeenCalledWith('s1', 'n1');
      const row = screen.getByText('Seride adı gizli').closest('[role="row"]')!;
      expect(row).toHaveTextContent('Ada Lovelace');
      await waitFor(() => expect(ask).not.toBeInTheDocument());
      const menu = await menuOf('Ada Lovelace');
      await waitFor(() => expect(menu).toHaveFocus());

      await user.click(menu);
      await user.click(await screen.findByRole('menuitem', { name: 'Adını yeniden göster…' }));
      const back = await screen.findByRole('alertdialog', {
        name: 'Ada Lovelace: adı seride yeniden gösterilsin mi?',
      });
      expect(back).toHaveTextContent('Tek yarışmanın sonucundan kaldırılmış ad geri gelmez.');
      api.showName.mockResolvedValue(undefined);
      api.leaderboard.mockResolvedValue(table(false));
      await user.click(within(back).getByRole('button', { name: 'Adı göster' }));
      expect(await screen.findByText('Ada Lovelace: adı yeniden görünüyor')).toBeInTheDocument();
      expect(api.showName).toHaveBeenCalledWith('s1', 'n1');
      expect(screen.queryByText('Seride adı gizli')).toBeNull();
    });

    it('is not offered for a name already gone from its result', async () => {
      api.get.mockResolvedValue(seriesFixture({ can: HIDER }));
      api.leaderboard.mockResolvedValue(table(false));
      render(<SeriesPage />);
      await menuOf('Ada Lovelace');
      expect(screen.queryByRole('button', { name: 'Adı gizli yarışmacı: eylemler' })).toBeNull();
    });

    it('is not offered for a team; a row without its kind is a person', async () => {
      api.get.mockResolvedValue(seriesFixture({ can: HIDER }));
      const row = (entrantId: string, displayName: string, kind?: string) => ({
        ...ada,
        entrantId,
        displayName,
        kind,
      });
      api.leaderboard.mockResolvedValue(
        seriesTable({
          rows: [
            row('n1', 'Ada Lovelace'),
            row('n2', 'Grace Hopper', 'individual'),
            row('n3', 'Kediler', 'team'),
          ],
        }),
      );
      render(<SeriesPage />);
      await menuOf('Ada Lovelace');
      await menuOf('Grace Hopper');
      expect(screen.getByText('Kediler')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Kediler: eylemler' })).toBeNull();
    });

    it('is not shown again for a deleted account', async () => {
      api.get.mockResolvedValue(seriesFixture({ can: HIDER }));
      const [first] = table(false).rows;
      api.leaderboard.mockResolvedValue(
        seriesTable({
          rows: [
            first,
            {
              ...gone,
              entrantId: 'n2',
              displayName: 'Silinmiş kullanıcı',
              nameState: 'erased',
              nameHiddenInSeries: true,
            },
          ],
        }),
      );
      render(<SeriesPage />);
      await menuOf('Ada Lovelace');
      expect(screen.getByText('Silinmiş kullanıcı')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Silinmiş kullanıcı: eylemler' })).toBeNull();
    });

    it.each([
      ['a member through the Team setting', { ...MEMBER, hideNames: false }],
      ['DK', { ...READER, hideNames: false }],
      ['a core before it', { manage: true, attach: true }],
    ])('is not offered to %s, who still reads the mark', async (_, can) => {
      api.get.mockResolvedValue(seriesFixture({ can }));
      api.leaderboard.mockResolvedValue(table(true));
      render(<SeriesPage />);
      expect(await screen.findByText('Seride adı gizli')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /: eylemler$/ })).toBeNull();
    });

    it.each([
      [
        'a person core cannot find in the other rounds',
        refusal(400, 'competition_invalid', { reason: 'entrant_person_unknown' }),
        /serinin öteki yarışmalarındaki kayıtlarla eşlenemiyor/,
      ],
      [
        'no answer',
        new ProblemError(504, 'x'),
        'Yanıt gelmedi; ad gizlenmiş olabilir. Yeniden deneyebilirsin.',
      ],
    ])('stays in the question on %s', async (_, cause, said) => {
      const user = userEvent.setup();
      api.get.mockResolvedValue(seriesFixture({ can: HIDER }));
      api.leaderboard.mockResolvedValue(table(false));
      api.hideName.mockRejectedValue(cause);
      render(<SeriesPage />);
      await user.click(await menuOf('Ada Lovelace'));
      await user.click(await screen.findByRole('menuitem', { name: 'Adını gizle…' }));
      const ask = await screen.findByRole('alertdialog');
      await user.click(within(ask).getByRole('button', { name: 'Adı gizle' }));
      expect(await within(ask).findByRole('alert')).toHaveTextContent(said);
      // What core has now is under the question
      expect(api.leaderboard).toHaveBeenCalledTimes(2);
    });
  });

  it('opens on the period core picks, and keeps another in the address', async () => {
    const user = userEvent.setup();
    const { rerender } = render(<SeriesPage />);
    await screen.findByText('Ada Lovelace');
    const pick = screen.getByRole('combobox', { name: 'Dönem ya da sezon' });
    expect(pick).toHaveValue('d:2026-guz');
    expect(api.leaderboard).toHaveBeenLastCalledWith('s1', { period: '', season: '' });
    await user.selectOptions(pick, '2026 Bahar');
    expect(mockReplace).toHaveBeenLastCalledWith('/series/s1?donem=2026-bahar', { scroll: false });
    await user.selectOptions(pick, await screen.findByRole('option', { name: '2026-2027' }));
    expect(mockReplace).toHaveBeenLastCalledWith('/series/s1?sezon=z1', { scroll: false });

    api.leaderboard.mockResolvedValue(
      seriesTable({ period: null, seasonId: 'z1', rows: [], competitions: [] }),
    );
    mockSearch = 'sezon=z1';
    rerender(<SeriesPage />);
    expect(await screen.findByText('İlan edilen sonuç yok')).toBeInTheDocument();
    expect(api.leaderboard).toHaveBeenLastCalledWith('s1', { period: '', season: 'z1' });
    // Of the season alone: nothing of the period read before it
    expect(screen.queryByText('Ada Lovelace')).toBeNull();
  });

  it('says how many Competitions no period takes, and leads who may to the periods', async () => {
    api.leaderboard.mockResolvedValue(seriesTable({ outsidePeriods: 2 }));
    const { unmount } = render(<SeriesPage />);
    expect(await screen.findByText(/2 yarışma hiçbir döneme girmiyor/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Dönemleri düzenle' })).toHaveAttribute(
      'href',
      '/series/s1?bolum=donemler',
    );
    unmount();
    api.get.mockResolvedValue(seriesFixture({ can: MEMBER }));
    const member = render(<SeriesPage />);
    expect(await screen.findByText(/2 yarışma hiçbir döneme girmiyor/)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Dönemleri düzenle' })).toBeNull();
    member.unmount();
    api.leaderboard.mockResolvedValue(seriesTable({ outsidePeriods: 0 }));
    render(<SeriesPage />);
    await screen.findByText('Ada Lovelace');
    expect(screen.queryByText(/hiçbir döneme girmiyor/)).toBeNull();
  });

  it('says a period that is gone and goes back to the current one', async () => {
    mockSearch = 'donem=eski';
    api.leaderboard.mockRejectedValue(refusal(404, 'period_not_found'));
    const user = userEvent.setup();
    render(<SeriesPage />);
    expect(await screen.findByText('Bu dönem artık yok')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Süzgeci temizle' }));
    expect(mockReplace).toHaveBeenLastCalledWith('/series/s1', { scroll: false });
  });

  it('adds up every Competition while no period has begun', async () => {
    api.get.mockResolvedValue(seriesFixture({ periods: [] }));
    api.leaderboard.mockResolvedValue(seriesTable({ period: null }));
    render(<SeriesPage />);
    await screen.findByText('Ada Lovelace');
    expect(screen.getByRole('combobox', { name: 'Dönem ya da sezon' })).toHaveDisplayValue(
      'Bütün yarışmalar',
    );
  });

  it('leads back to every Competition from a period that has not begun', async () => {
    const later = {
      slug: 'sonra',
      name: 'Sonraki dönem',
      startsOn: '2999-01-01',
      endsOn: '2999-06-30',
    };
    api.get.mockResolvedValue(seriesFixture({ periods: [later] }));
    api.leaderboard.mockResolvedValue(seriesTable({ period: later, rows: [], competitions: [] }));
    mockSearch = 'donem=sonra';
    const user = userEvent.setup();
    render(<SeriesPage />);
    await screen.findByText('İlan edilen sonuç yok');
    const pick = screen.getByRole('combobox', { name: 'Dönem ya da sezon' });
    expect(pick).toHaveDisplayValue('Sonraki dönem');
    await user.selectOptions(pick, 'Bütün yarışmalar');
    expect(mockReplace).toHaveBeenLastCalledWith('/series/s1', { scroll: false });
  });
});

describe('Its periods', () => {
  beforeEach(() => {
    mockSearch = 'bolum=donemler';
  });

  const row = (name: string) => screen.findByRole('group', { name });
  const day = async (group: HTMLElement, label: string, text: string) => {
    const user = userEvent.setup();
    const field = within(group).getByLabelText(label);
    await user.clear(field);
    await user.type(field, text);
    await user.tab();
  };
  const save = () => userEvent.setup().click(screen.getByRole('button', { name: 'Kaydet' }));

  it('saves the whole list over the Series it was read from', async () => {
    const saved = seriesFixture({ updatedAt: '2026-12-02T00:00:00.654321Z' });
    api.setPeriods.mockResolvedValue(saved);
    const user = userEvent.setup();
    render(<SeriesPage />);
    await user.click(await screen.findByRole('button', { name: 'Dönem ekle' }));
    const added = await row('3. dönem');
    // The new row takes the keyboard
    const name = within(added).getByLabelText('Ad');
    await waitFor(() => expect(name).toHaveFocus());
    await user.type(name, '2027 Bahar');
    await day(added, 'İlk gün', '15.02.2027');
    await day(added, 'Son gün', '30.06.2027');
    await save();
    await waitFor(() => expect(api.setPeriods).toHaveBeenCalledTimes(1));
    expect(api.setPeriods).toHaveBeenCalledWith('s1', {
      periods: [
        ...seriesFixture().periods,
        { name: '2027 Bahar', startsOn: '2027-02-15', endsOn: '2027-06-30' },
      ],
      // To the microsecond, as core sent it
      basedOn: '2026-12-01T10:00:00.123456Z',
    });
    expect(await screen.findAllByText('Dönemler kaydedildi')).not.toHaveLength(0);
  });

  it('says a refused period on its own row, and keeps what was typed', async () => {
    api.setPeriods.mockRejectedValue(
      refusal(400, 'competition_invalid', { reason: 'period_overlap', index: 0 }),
    );
    render(<SeriesPage />);
    const bahar = await row('2026 Bahar');
    await day(bahar, 'Son gün', '20.09.2026');
    await save();
    const said = await within(bahar).findByRole('alert');
    expect(said).toHaveTextContent('Günleri "2026 Güz" dönemiyle çakışıyor.');
    expect(bahar).toHaveAccessibleDescription('Günleri "2026 Güz" dönemiyle çakışıyor.');
    expect(within(await row('2026 Güz')).queryByRole('alert')).toBeNull();
    expect(within(bahar).getByLabelText('Son gün')).toHaveValue('20.09.2026');
    await waitFor(() => expect(within(bahar).getByLabelText('İlk gün')).toHaveFocus());
    // Correcting it takes the reason away
    await day(bahar, 'Son gün', '30.06.2026');
    expect(within(bahar).queryByRole('alert')).toBeNull();
  });

  it('keeps the periods typed when Yenile cannot read', async () => {
    render(<SeriesPage />);
    const guz = await row('2026 Güz');
    await day(guz, 'Son gün', '07.02.2027');
    api.get.mockRejectedValueOnce(new Error('ağ'));
    await userEvent.setup().click(screen.getByRole('button', { name: 'Yenile' }));
    expect(await screen.findByText('Seri yenilenemedi')).toBeInTheDocument();
    expect(within(guz).getByLabelText('Son gün')).toHaveValue('07.02.2027');
    expect(guz).toBeInTheDocument();
  });

  it('marks the name core refused', async () => {
    api.setPeriods.mockRejectedValue(
      refusal(400, 'competition_invalid', { reason: 'name_required', index: 1 }),
    );
    const user = userEvent.setup();
    render(<SeriesPage />);
    const guz = await row('2026 Güz');
    const name = within(guz).getByLabelText('Ad');
    await user.clear(name);
    await save();
    expect(await screen.findByText('Ad gerekli.')).toBeInTheDocument();
    expect(name).toHaveAttribute('aria-invalid', 'true');
    expect(name).toHaveFocus();
  });

  describe('that another manager changes meanwhile', () => {
    const yaz = { slug: 'yaz', name: 'Yaz', startsOn: '2026-07-01', endsOn: '2026-08-31' };
    const [bahar, guz] = seriesFixture().periods;
    const theirs = (values: Partial<Series>) =>
      seriesFixture({ updatedAt: '2026-12-01T10:05:00.000001Z', ...values });

    it('takes theirs in, keeps what was typed, and saves over the newer Series', async () => {
      const latest = theirs({ periods: [bahar, yaz, guz] });
      render(<SeriesPage />);
      await day(await row('2026 Güz'), 'Son gün', '07.02.2027');
      api.setPeriods.mockRejectedValueOnce(changed());
      api.get.mockResolvedValue(latest);
      await save();
      expect(
        await screen.findByText(/Dönemler bu arada değişti ve listeye alındı/),
      ).toBeInTheDocument();
      // Nothing was written over: theirs is on the page, with what the reader typed
      expect(api.setPeriods).toHaveBeenCalledTimes(1);
      expect(await row('Yaz')).toBeInTheDocument();
      expect(within(await row('2026 Güz')).getByLabelText('Son gün')).toHaveValue('07.02.2027');

      api.setPeriods.mockResolvedValue(theirs({ updatedAt: '2026-12-01T10:06:00.000001Z' }));
      await save();
      await waitFor(() => expect(api.setPeriods).toHaveBeenCalledTimes(2));
      expect(api.setPeriods).toHaveBeenLastCalledWith('s1', {
        periods: [bahar, yaz, { ...guz, endsOn: '2027-02-07' }],
        basedOn: '2026-12-01T10:05:00.000001Z',
      });
    });

    it('says what theirs is where both changed the same period', async () => {
      render(<SeriesPage />);
      await day(await row('2026 Güz'), 'Son gün', '07.02.2027');
      api.setPeriods.mockRejectedValueOnce(changed());
      api.get.mockResolvedValue(theirs({ periods: [bahar, { ...guz, startsOn: '2026-09-21' }] }));
      await save();
      const both = await row('2026 Güz');
      expect(
        await within(both).findByText(
          'Bu arada değişti: "2026 Güz", 21 Eyl 2026 – 31 Oca 2027. Kaydedersen seninki kalır.',
        ),
      ).toBeInTheDocument();
      expect(within(both).getByLabelText('Son gün')).toHaveValue('07.02.2027');
    });

    it('saves again by itself when only another setting changed', async () => {
      render(<SeriesPage />);
      await day(await row('2026 Güz'), 'Son gün', '07.02.2027');
      api.setPeriods.mockRejectedValueOnce(changed()).mockResolvedValueOnce(theirs({}));
      api.get.mockResolvedValue(theirs({ name: 'AGC ligi' }));
      await save();
      await waitFor(() => expect(api.setPeriods).toHaveBeenCalledTimes(2));
      expect(api.setPeriods).toHaveBeenLastCalledWith(
        's1',
        expect.objectContaining({ basedOn: '2026-12-01T10:05:00.000001Z' }),
      );
      expect(screen.queryByText(/bu arada değişti/)).toBeNull();
    });
  });
});

describe('Its settings', () => {
  beforeEach(() => {
    mockSearch = 'bolum=ayarlar';
  });

  it('sends what changed alone', async () => {
    api.update.mockResolvedValue(
      seriesFixture({ aggregation: 'best_n', bestN: 5, updatedAt: '2026-12-02T00:00:00Z' }),
    );
    const user = userEvent.setup();
    render(<SeriesPage />);
    await user.click(await screen.findByRole('radio', { name: 'En iyi sonuçların toplamı' }));
    await user.click(screen.getByRole('button', { name: 'Kaydet' }));
    expect(
      await screen.findByText('Kaç sonucun sayılacağını 1 ile 100 arasında yaz.'),
    ).toBeInTheDocument();
    expect(api.update).not.toHaveBeenCalled();
    const count = screen.getByLabelText('Kaç sonuç sayılır');
    expect(count).toHaveAttribute('aria-invalid', 'true');
    await user.type(count, '5');
    await user.click(screen.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() =>
      expect(api.update).toHaveBeenCalledWith('s1', { aggregation: 'best_n', bestN: 5 }),
    );
    expect(await screen.findAllByText('Seri kaydedildi')).not.toHaveLength(0);
  });

  it('counts awards where that is asked for', async () => {
    api.update.mockResolvedValue(seriesFixture({ aggregation: 'count_awards' }));
    const user = userEvent.setup();
    render(<SeriesPage />);
    await user.click(await screen.findByRole('radio', { name: 'Ödül sayısı' }));
    await user.click(screen.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() =>
      expect(api.update).toHaveBeenCalledWith('s1', { aggregation: 'count_awards' }),
    );
  });

  it('reads the scores typed with blanks, and says how when it cannot', async () => {
    api.update.mockResolvedValue(seriesFixture({ scorePresets: [10, 12.5] }));
    const user = userEvent.setup();
    render(<SeriesPage />);
    const presets = await screen.findByLabelText('Puan yazarken önerilenler');
    expect(presets).toHaveValue('30 50 60');
    await user.clear(presets);
    await user.type(presets, '10,12,5');
    await user.click(screen.getByRole('button', { name: 'Kaydet' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      '"10,12,5": En çok üç ondalıklı bir sayı yaz.',
    );
    // Read two ways: a thousand or a decimal
    await user.clear(presets);
    await user.type(presets, '30 1.250');
    await user.click(screen.getByRole('button', { name: 'Kaydet' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      '"1.250": Binlikse 1250, ondalıksa 1,250 yaz.',
    );
    expect(presets).toHaveAttribute('aria-invalid', 'true');
    expect(api.update).not.toHaveBeenCalled();
    await user.clear(presets);
    await user.type(presets, '10 12,5');
    await user.click(screen.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() =>
      expect(api.update).toHaveBeenCalledWith('s1', { scorePresets: [10, 12.5] }),
    );
  });

  it('keeps what is typed when Yenile brings another manager’s change', async () => {
    const user = userEvent.setup();
    render(<SeriesPage />);
    const name = await screen.findByLabelText('Ad');
    await user.clear(name);
    await user.type(name, 'AGC ligi');
    api.get.mockResolvedValue(
      seriesFixture({ tieRule: 'more_rounds', updatedAt: '2026-12-02T00:00:00Z' }),
    );
    await user.click(screen.getByRole('button', { name: 'Yenile' }));
    await waitFor(() =>
      expect(screen.getByRole('radio', { name: 'Daha çok yarışmaya katılan önde' })).toBeChecked(),
    );
    expect(name).toHaveValue('AGC ligi');
    api.update.mockResolvedValue(seriesFixture({ name: 'AGC ligi' }));
    await user.click(screen.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(api.update).toHaveBeenCalledWith('s1', { name: 'AGC ligi' }));
  });

  it('keeps what is typed when Yenile cannot read, says so, and reads again', async () => {
    const user = userEvent.setup();
    render(<SeriesPage />);
    const name = await screen.findByLabelText('Ad');
    await user.clear(name);
    await user.type(name, 'AGC ligi');
    api.get.mockRejectedValueOnce(new Error('ağ'));
    await user.click(screen.getByRole('button', { name: 'Yenile' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Seri yenilenemedi');
    // The form itself stays, not a new one
    expect(name).toBeInTheDocument();
    expect(name).toHaveValue('AGC ligi');
    await user.click(screen.getByRole('button', { name: 'Tekrar dene' }));
    await waitFor(() => expect(screen.queryByText('Seri yenilenemedi')).toBeNull());
    expect(name).toBeInTheDocument();
    expect(name).toHaveValue('AGC ligi');
    expect(document.body).not.toHaveFocus();
  });

  it('archives after asking, and Geri al brings it back', async () => {
    api.archive.mockResolvedValue(undefined);
    api.restore.mockResolvedValue(seriesFixture());
    const user = userEvent.setup();
    render(<SeriesPage />);
    await user.click(await screen.findByRole('button', { name: 'Seriyi arşivle' }));
    const ask = await screen.findByRole('alertdialog', { name: '"AGC" arşivlensin mi?' });
    expect(ask).toHaveTextContent('Yarışmaları bağlı kalır');
    await user.click(within(ask).getByRole('button', { name: 'Seriyi arşivle' }));
    await waitFor(() => expect(api.archive).toHaveBeenCalledWith('s1'));
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/series'));
    await act(async () => {
      (await screen.findByRole('button', { name: 'Geri al' })).click();
    });
    await waitFor(() => expect(api.restore).toHaveBeenCalledWith('s1'));
  });
});
