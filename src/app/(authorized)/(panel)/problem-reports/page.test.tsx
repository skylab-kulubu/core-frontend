import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import ProblemReportsPage from '@/app/(authorized)/(panel)/problem-reports/page';
import { capabilitiesApi } from '@/lib/api/capabilities';
import { ProblemError } from '@/lib/api/core';
import { keptRead, keptReadCount } from '@/lib/api/core-read-cache';
import {
  problemReportsApi,
  type ProblemReport,
  type ProblemReportSummary,
} from '@/lib/api/problem-reports';
import { PROBLEM_REPORTS_CHANGED } from '@/lib/problem-reports';

const mockAddress = { search: '' };
jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn() }),
  usePathname: () => '/problem-reports',
  useSearchParams: () => new URLSearchParams(mockAddress.search),
}));
jest.mock('@/lib/api/capabilities', () => ({ capabilitiesApi: { get: jest.fn() } }));
jest.mock('@/lib/api/problem-reports', () => ({
  problemReportsApi: {
    list: jest.fn(),
    get: jest.fn(),
    update: jest.fn(),
    imageLinks: jest.fn(),
    image: jest.fn(),
  },
}));

const api = jest.mocked(problemReportsApi);

const summary = (id: string, extra: Partial<ProblemReportSummary> = {}): ProblemReportSummary => ({
  id,
  app: 'skyapp',
  kind: 'bug',
  preview: `Bildirim ${id}`,
  appVersion: '2.4.1',
  platform: 'ios',
  status: 'open',
  createdAt: '2026-12-20T10:00:00Z',
  ...extra,
});

const detail = (extra: Partial<ProblemReport> = {}): ProblemReport => ({
  id: 'a',
  app: 'skyapp',
  kind: 'bug',
  description: 'Takvim sekmesine basınca uygulama kapanıyor.',
  context: {
    appVersion: '2.4.1',
    platform: 'ios',
    osVersion: '19.1',
    device: 'iPhone 15',
    locale: 'tr-TR',
    screen: 'takvim',
  },
  status: 'open',
  answer: null,
  createdAt: '2026-12-20T10:00:00Z',
  updatedAt: '2026-12-20T10:00:00.123456Z',
  reporter: { id: 'u9', displayName: 'Deniz Kaya' },
  ...extra,
});

const refusal = (status: number, code?: string) => new ProblemError(status, 'x', { code });

function signedIn(can: Record<string, boolean>) {
  jest.mocked(capabilitiesApi.get).mockResolvedValue({ can });
}
const MANAGES = { 'problemReport.read': true, 'problemReport.manage': true };
const READS = { 'problemReport.read': true, 'problemReport.manage': false };

async function renderPage(search = '') {
  mockAddress.search = search;
  window.history.replaceState(null, '', `/problem-reports${search ? `?${search}` : ''}`);
  await act(async () => {
    render(<ProblemReportsPage />);
  });
  return userEvent.setup();
}

const openReport = async () => {
  const user = await renderPage('panel=a');
  const panel = await screen.findByRole('dialog');
  await within(panel).findByText(/uygulama kapanıyor/);
  return { user, panel };
};

beforeEach(() => {
  jest.clearAllMocks();
  signedIn(MANAGES);
  api.list.mockResolvedValue({ items: [summary('a')], nextCursor: '' });
  api.get.mockResolvedValue(detail());
  api.imageLinks.mockRejectedValue(refusal(404));
  URL.createObjectURL = jest.fn(() => 'blob:goruntu');
  URL.revokeObjectURL = jest.fn();
});

describe('the list', () => {
  it('asks core for nothing without problemReport.read', async () => {
    signedIn({});
    await renderPage();
    expect(api.list).not.toHaveBeenCalled();
    expect(screen.queryByText('Sorun bildirimleri')).toBeNull();
  });

  it('shows the open ones, counts each view and narrows by version', async () => {
    api.list.mockResolvedValue({
      items: [
        summary('a'),
        summary('b', { appVersion: '2.3.0', platform: 'android', kind: 'suggestion' }),
        summary('c', { status: 'closed' }),
      ],
      nextCursor: '',
    });
    const user = await renderPage();
    expect(await screen.findByText('Bildirim a')).toBeVisible();
    expect(screen.getByText(/Öneri · Android · 2\.3\.0/)).toBeVisible();
    expect(screen.queryByText('Bildirim c')).toBeNull();
    const views = screen.getByRole('group', { name: 'Bildirim durumu' });
    expect(within(views).getByRole('button', { name: /Açık/ })).toHaveTextContent('2');
    expect(within(views).getByRole('button', { name: /Kapalı/ })).toHaveTextContent('1');

    await user.selectOptions(screen.getByLabelText('Uygulama sürümü'), '2.3.0');
    expect(screen.queryByText('Bildirim a')).toBeNull();
    expect(screen.getByText('Bildirim b')).toBeVisible();
  });

  it('says so when none is open', async () => {
    api.list.mockResolvedValue({ items: [summary('c', { status: 'closed' })], nextCursor: '' });
    await renderPage();
    expect(await screen.findByText('Açık bildirim yok')).toBeVisible();
  });

  it('offers a retry when it cannot be read', async () => {
    api.list.mockRejectedValueOnce(refusal(503, 'problem_report_unavailable'));
    const user = await renderPage();
    expect(await screen.findByText(/Bildirimler şu an okunamıyor/)).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Tekrar dene' }));
    expect(await screen.findByText('Bildirim a')).toBeVisible();
  });
});

describe('refreshing and the longest list', () => {
  it('tells the menu how many are open once it has read the list', async () => {
    api.list.mockResolvedValue({
      items: [summary('a'), summary('b'), summary('c', { status: 'closed' })],
      nextCursor: '',
    });
    const heard = jest.fn((event: Event) => (event as CustomEvent).detail);
    window.addEventListener(PROBLEM_REPORTS_CHANGED, heard);
    await renderPage();
    await screen.findByText('Bildirim a');
    expect(heard.mock.results.map(({ value }) => value)).toEqual([2]);
    window.removeEventListener(PROBLEM_REPORTS_CHANGED, heard);
  });

  it('reads core again on Yenile, not the answers kept a moment ago', async () => {
    const user = await renderPage();
    await screen.findByText('Bildirim a');
    await keptRead('/v1/problem-reports?limit=100', async () => ({ status: 200, text: '{}' }));
    await keptRead('/v1/events', async () => ({ status: 200, text: '[]' }));
    const before = keptReadCount();
    await user.click(screen.getByRole('button', { name: 'Yenile' }));
    expect(keptReadCount()).toBe(before - 1);
    await waitFor(() => expect(api.list).toHaveBeenCalledTimes(2));
  });

  it('says when core has more reports than it lists', async () => {
    api.list.mockResolvedValue({ items: [summary('a')], nextCursor: 'next' });
    await renderPage();
    expect(await screen.findByText('İlk 2000 bildirim gösteriliyor.')).toBeVisible();
  });
});

describe('a report', () => {
  it('shows the whole text, the device and who sent it', async () => {
    const { panel } = await openReport();
    for (const text of ['Deniz Kaya', 'SkyApp 2.4.1', 'iOS 19.1', 'iPhone 15', 'takvim']) {
      expect(within(panel).getByText(text)).toBeVisible();
    }
    // Screenshots are off in this core: not a word about them
    await waitFor(() => expect(api.imageLinks).toHaveBeenCalledWith('a'));
    expect(within(panel).queryByText(/Ekran görüntü/)).toBeNull();
  });

  it('gives DK the answer to read and nothing to change', async () => {
    signedIn(READS);
    api.get.mockResolvedValue(detail({ answer: 'Düzelttik.' }));
    const { panel } = await openReport();
    expect(within(panel).getByText('Düzelttik.')).toBeVisible();
    expect(within(panel).queryByRole('textbox')).toBeNull();
    expect(
      within(panel).queryByRole('button', { name: /Bildirimi kapat|kaydet|Yeniden aç/ }),
    ).toBeNull();
  });

  it('sends a first answer with the revision it was written on', async () => {
    const { user, panel } = await openReport();
    expect(within(panel).getByText(/yalnız bildirene e-postayla gider/)).toBeVisible();
    const save = within(panel).getByRole('button', { name: 'Yanıtı kaydet' });
    expect(save).toBeDisabled();
    api.update.mockResolvedValue(detail({ answer: 'Bakıyoruz.' }));
    await user.type(within(panel).getByLabelText('Yanıt'), ' Bakıyoruz. ');
    await user.click(save);
    expect(api.update).toHaveBeenCalledWith('a', '2026-12-20T10:00:00.123456Z', {
      answer: 'Bakıyoruz.',
    });
    // The same answer is not sent twice
    await waitFor(() => expect(within(panel).getByLabelText('Yanıt')).toHaveValue('Bakıyoruz.'));
    expect(save).toBeDisabled();
  });

  it('closes alone without the answer, and tells the menu to count again', async () => {
    api.get.mockResolvedValue(detail({ answer: 'Düzelttik.' }));
    const heard = jest.fn();
    window.addEventListener(PROBLEM_REPORTS_CHANGED, heard);
    const { user, panel } = await openReport();
    heard.mockClear();
    api.update.mockResolvedValue(detail({ answer: 'Düzelttik.', status: 'closed' }));
    await user.click(within(panel).getByRole('button', { name: 'Bildirimi kapat' }));
    expect(api.update).toHaveBeenCalledWith('a', expect.any(String), { status: 'closed' });
    expect(await within(panel).findByRole('button', { name: 'Yeniden aç' })).toBeVisible();
    expect(heard).toHaveBeenCalledTimes(1);
    window.removeEventListener(PROBLEM_REPORTS_CHANGED, heard);
  });

  it('answers and closes in one request', async () => {
    const { user, panel } = await openReport();
    api.update.mockResolvedValue(detail({ answer: 'Düzelttik.', status: 'closed' }));
    await user.type(within(panel).getByLabelText('Yanıt'), 'Düzelttik.');
    await user.click(within(panel).getByRole('button', { name: 'Yanıtı kaydet ve kapat' }));
    expect(api.update).toHaveBeenCalledWith('a', expect.any(String), {
      answer: 'Düzelttik.',
      status: 'closed',
    });
  });

  it('opens a closed report again to change its answer', async () => {
    api.get.mockResolvedValue(detail({ status: 'closed', answer: 'Düzelttik.' }));
    const { user, panel } = await openReport();
    api.update.mockResolvedValue(detail({ answer: 'Yeniden bakıyoruz.' }));
    await user.clear(within(panel).getByLabelText('Yanıt'));
    await user.type(within(panel).getByLabelText('Yanıt'), 'Yeniden bakıyoruz.');
    await user.click(within(panel).getByRole('button', { name: 'Yeniden aç ve yanıtı kaydet' }));
    expect(api.update).toHaveBeenCalledWith('a', expect.any(String), {
      answer: 'Yeniden bakıyoruz.',
      status: 'open',
    });
  });

  it('keeps the draft when another person saved first, and sends it only when asked', async () => {
    const { user, panel } = await openReport();
    await user.type(within(panel).getByLabelText('Yanıt'), 'Benim yanıtım');
    const theirs = detail({ answer: 'Onun yanıtı', updatedAt: '2026-12-20T11:00:00.654321Z' });
    api.update.mockRejectedValueOnce(refusal(409, 'problem_report_changed'));
    api.get.mockResolvedValue(theirs);
    await user.click(within(panel).getByRole('button', { name: 'Yanıtı kaydet' }));

    expect(await within(panel).findByText('Onun yanıtı')).toBeVisible();
    expect(within(panel).getByText(/bu arada değişti/)).toBeVisible();
    expect(within(panel).getByLabelText('Yanıt')).toHaveValue('Benim yanıtım');
    expect(api.update).toHaveBeenCalledTimes(1);

    api.update.mockResolvedValue({ ...theirs, answer: 'Benim yanıtım' });
    await user.click(within(panel).getByRole('button', { name: 'Yanıtı kaydet' }));
    expect(api.update).toHaveBeenLastCalledWith('a', theirs.updatedAt, {
      answer: 'Benim yanıtım',
    });
  });

  it('says nothing of a typed answer when only the closing was refused', async () => {
    const { user, panel } = await openReport();
    api.update.mockRejectedValueOnce(refusal(409, 'problem_report_changed'));
    api.get.mockResolvedValue(
      detail({ answer: 'Onun yanıtı', updatedAt: '2026-12-20T11:00:00.654321Z' }),
    );
    await user.click(within(panel).getByRole('button', { name: 'Bildirimi kapat' }));
    expect(await within(panel).findByRole('alert')).toHaveTextContent(
      'Bildirim bu arada değişti. Güncel hâline bakıp yeniden dene.',
    );
    expect(within(panel).queryByText(/yazdığın kaydedilmedi/)).toBeNull();
  });

  it('takes a repeat for done when the first try went through and its answer was lost', async () => {
    const { user, panel } = await openReport();
    api.update
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockRejectedValueOnce(refusal(409, 'problem_report_changed'));
    await user.type(within(panel).getByLabelText('Yanıt'), 'Düzelttik.');
    await user.click(within(panel).getByRole('button', { name: 'Yanıtı kaydet ve kapat' }));
    expect(await within(panel).findByRole('alert')).toBeVisible();
    api.get.mockResolvedValue(
      detail({
        answer: 'Düzelttik.',
        status: 'closed',
        updatedAt: '2026-12-20T11:00:00.654321Z',
      }),
    );
    await user.click(within(panel).getByRole('button', { name: 'Yanıtı kaydet ve kapat' }));
    expect(await within(panel).findByRole('button', { name: 'Yeniden aç' })).toBeVisible();
    expect(within(panel).queryByRole('alert')).toBeNull();
    expect(within(panel).getByLabelText('Yanıt')).toHaveValue('Düzelttik.');
  });

  it('clears the report once core no longer shows it', async () => {
    const { user, panel } = await openReport();
    api.update.mockRejectedValue(refusal(403, 'problem_report_forbidden'));
    api.get.mockRejectedValue(refusal(403, 'problem_report_forbidden'));
    await user.click(within(panel).getByRole('button', { name: 'Bildirimi kapat' }));
    expect(await within(panel).findByText('Bildirim açılamıyor')).toBeVisible();
    expect(within(panel).queryByText(/uygulama kapanıyor/)).toBeNull();
  });
});

describe('the screenshots', () => {
  const link = (n: number) => ({ url: `https://x/v1/r/${n}`, expiresAt: '2026-12-20T10:05:00Z' });

  it('shows them in order and frees them when the report closes', async () => {
    api.imageLinks.mockResolvedValue([link(1), link(2)]);
    api.image.mockResolvedValue(new Blob(['x']));
    let made = 0;
    URL.createObjectURL = jest.fn(() => `blob:${(made += 1)}`);
    mockAddress.search = 'panel=a';
    const view = render(<ProblemReportsPage />);
    expect(await screen.findByRole('img', { name: /Ekran görüntüsü 1/ })).toHaveAttribute(
      'src',
      'blob:1',
    );
    expect(screen.getByRole('img', { name: /Ekran görüntüsü 2/ })).toHaveAttribute('src', 'blob:2');
    view.unmount();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:1');
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:2');
  });

  it('asks for new links once when one ran out', async () => {
    api.imageLinks.mockResolvedValue([link(1)]);
    api.image
      .mockRejectedValueOnce(refusal(403, 'media_link_expired'))
      .mockResolvedValue(new Blob(['x']));
    await openReport();
    expect(await screen.findByRole('img', { name: /Ekran görüntüsü 1/ })).toBeVisible();
    expect(api.imageLinks).toHaveBeenCalledTimes(2);
  });

  it('clears the whole report when the access is gone', async () => {
    api.imageLinks.mockImplementation(async () => {
      api.get.mockRejectedValue(refusal(403, 'problem_report_forbidden'));
      throw refusal(403, 'problem_report_forbidden');
    });
    await renderPage('panel=a');
    expect(await screen.findByText('Bildirim açılamıyor')).toBeVisible();
    expect(screen.queryByText(/uygulama kapanıyor/)).toBeNull();
  });
});
