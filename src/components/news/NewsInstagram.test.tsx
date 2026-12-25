import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ToastProvider } from '@skylab-kulubu/skylcn-ui';
import { NewsInstagramDrawer } from '@/components/news/NewsInstagram';
import { ProblemError } from '@/lib/api/core';
import { saveBlob } from '@/lib/api/exports';
import { mediaApi } from '@/lib/api/media';
import { newsApi } from '@/lib/api/news';
import { newsShortLinkApi } from '@/lib/api/news-short-link';
import { urlsApi, type ShortUrl } from '@/lib/api/urls';
import type { CapabilitiesState } from '@/lib/capabilities-context';
import { instagramJpeg } from '@/lib/instagram-image';
import { SHARED_LINK } from '@/test/news-short-link';

let can: Record<string, boolean>;
jest.mock('@/lib/capabilities-context', () => ({
  useCapabilities: () => ({ status: 'ready', data: { can } }) as unknown as CapabilitiesState,
}));
jest.mock('@/context/AuthContext', () => ({ useAuth: () => ({ user: null }) }));
jest.mock('@/lib/api/news', () => ({ newsApi: { preview: jest.fn() } }));
jest.mock('@/lib/api/media', () => ({ mediaApi: { get: jest.fn() } }));
jest.mock('@/lib/api/urls', () => ({
  ...jest.requireActual('@/lib/api/urls'),
  urlsApi: { listMine: jest.fn(), listAll: jest.fn(), create: jest.fn(), availability: jest.fn() },
}));
jest.mock('@/lib/api/news-short-link', () => ({
  ...jest.requireActual('@/lib/api/news-short-link'),
  newsShortLinkApi: { get: jest.fn(), open: jest.fn() },
}));
jest.mock('@/lib/instagram-image', () => ({ instagramJpeg: jest.fn() }));
jest.mock('@/lib/api/exports', () => ({ saveBlob: jest.fn() }));

const preview = jest.mocked(newsApi.preview);
const urls = jest.mocked(urlsApi);
const shared = jest.mocked(newsShortLinkApi);
const jpeg = jest.mocked(instagramJpeg);

const TARGET =
  'https://yildizskylab.com/haberler/bahar?utm_source=instagram&utm_medium=social&utm_campaign=bahar';
const NEWS = {
  slug: 'bahar',
  title: 'Bahar şenliği',
  summary: 'Program belli oldu',
  tags: ['şenlik'],
  cover: { mediaId: 'm1', alt: 'Sahne' },
  gallery: [{ mediaId: 'm2' }, { mediaId: 'm1' }],
  canonicalUrl: 'https://yildizskylab.com/haberler/bahar',
};
const link = { id: 'u1', alias: 'bahar', url: TARGET, clickCount: 0 } as ShortUrl;

function open(user = userEvent.setup()) {
  render(
    <ToastProvider>
      <NewsInstagramDrawer newsId="n1" open onClose={jest.fn()} />
    </ToastProvider>,
  );
  return user;
}

beforeAll(() => {
  if (!('PointerEvent' in window)) {
    Object.defineProperty(window, 'PointerEvent', { value: MouseEvent, configurable: true });
  }
});

beforeEach(() => {
  jest.resetAllMocks();
  can = { 'url.create': true, 'url.listMine': true };
  preview.mockResolvedValue(NEWS as never);
  jest.mocked(mediaApi.get).mockImplementation((id) =>
    Promise.resolve({
      id,
      url: `images/${id}`,
      sizes: { page: { url: `images/${id}/page.jpg` } },
    } as never),
  );
  // An older core has no such route
  shared.get.mockRejectedValue(new ProblemError(404, 'Not Found'));
  urls.listMine.mockResolvedValue([]);
  urls.availability.mockImplementation((alias) => Promise.resolve({ alias, available: true }));
  urls.create.mockResolvedValue(link);
  jpeg.mockResolvedValue(new Blob(['x']));
});

it('reads the live version and saves its pictures one by one in the chosen shape', async () => {
  const user = open();
  await user.selectOptions(await screen.findByLabelText('Biçim'), 'square');
  expect(preview).toHaveBeenCalledWith('n1', 'live');
  expect(screen.getAllByRole('listitem')).toHaveLength(2);
  jpeg.mockRejectedValueOnce(new Error('no'));
  await user.click(screen.getByRole('button', { name: 'Hepsini indir' }));
  expect(await screen.findByText('Hazırlanamadı: 1. görsel. Yeniden dene.')).toBeInTheDocument();
  expect(jest.mocked(saveBlob).mock.calls.map(([, name]) => name)).toEqual([
    'bahar-2-1080x1080.jpg',
  ]);
  expect(jpeg).toHaveBeenLastCalledWith(
    [expect.stringMatching(/images\/m2$/), expect.stringMatching(/images\/m2\/page\.jpg$/)],
    expect.objectContaining({ width: 1080, height: 1080 }),
  );
});

it('copies the text, and selects it when the browser refuses', async () => {
  const user = open();
  const text = await screen.findByLabelText<HTMLTextAreaElement>('Gönderi metni');
  expect(text).toHaveValue('Bahar şenliği\n\nProgram belli oldu\n\n#şenlik');
  await user.click(screen.getByRole('button', { name: 'Metni kopyala' }));
  expect(await screen.findByText('Metin kopyalandı')).toBeInTheDocument();
  await expect(navigator.clipboard.readText()).resolves.toBe(text.value);

  const refuse = jest.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('no'));
  await user.click(screen.getByRole('button', { name: 'Metni kopyala' }));
  expect(
    await screen.findByText('Kopyalanamadı; seçili metni kendin kopyala.'),
  ).toBeInTheDocument();
  expect(text).toHaveFocus();
  expect(text.selectionEnd - text.selectionStart).toBe(text.value.length);
  refuse.mockRestore();
});

describe('the shared Short link', () => {
  const none = new ProblemError(404, 'Not Found', { code: 'news_no_short_link' });
  const make = () => screen.findByRole('button', { name: 'Kısa link oluştur' });
  // The person's own links are not looked through, and none is made among them
  afterEach(() => {
    expect(urls.listMine).not.toHaveBeenCalled();
    expect(urls.create).not.toHaveBeenCalled();
  });

  it.each([true, false])('is there whoever opened it (may create: %s)', async (may) => {
    can = { 'url.create': may };
    shared.get.mockResolvedValue(SHARED_LINK);
    open();
    expect(await screen.findByLabelText('Kısa link')).toHaveValue('https://skyl.app/bahar-2/ig');
    expect(screen.queryByRole('button', { name: 'Kısa link oluştur' })).not.toBeInTheDocument();
    expect(shared.get).toHaveBeenCalledWith('n1');
    expect(shared.open).not.toHaveBeenCalled();
  });

  it('is opened by the button alone, under the name core gives it', async () => {
    shared.get.mockRejectedValue(none);
    shared.open.mockResolvedValue(SHARED_LINK);
    const user = open();
    const button = await make();
    expect(screen.queryByLabelText('Kısa ad')).not.toBeInTheDocument();
    expect(shared.open).not.toHaveBeenCalled();
    await user.click(button);
    const address = await screen.findByLabelText('Kısa link');
    expect(address).toHaveValue('https://skyl.app/bahar-2/ig');
    expect(address).toHaveFocus();
    expect(shared.open.mock.calls).toEqual([['n1']]);
  });

  it.each([
    [403, 'news_short_link_not_allowed', 'Kısa link oluşturma yetkin yok.'],
    [409, 'news_not_published', 'Kayıt yayında değil.'],
    [409, 'news_no_page', 'Bu kaydın web sayfası yok.'],
  ])('says why it was not opened (%s %s)', async (status, code, text) => {
    shared.get.mockRejectedValue(none);
    shared.open.mockRejectedValueOnce(new ProblemError(status, 'x', { code }));
    shared.open.mockResolvedValue(SHARED_LINK);
    const user = open();
    await user.click(await make());
    expect(await screen.findByText(text)).toHaveAttribute('role', 'alert');
    await user.click(await make());
    expect(await screen.findByLabelText('Kısa link')).toBeInTheDocument();
  });

  it("is the page's own address for who may not open the first one", async () => {
    can = {};
    shared.get.mockRejectedValue(none);
    open();
    expect(await screen.findByLabelText('Sayfa adresi')).toHaveValue(TARGET);
    expect(screen.queryByRole('button', { name: 'Kısa link oluştur' })).not.toBeInTheDocument();
  });

  it('is read again after a failure, not opened', async () => {
    shared.get.mockRejectedValueOnce(new ProblemError(503, 'x')).mockResolvedValue(SHARED_LINK);
    const user = open();
    expect(await screen.findByText('Kısa link okunamadı')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Yeniden dene' }));
    expect(await screen.findByLabelText('Kısa link')).toBeInTheDocument();
    expect(shared.open).not.toHaveBeenCalled();
  });
});

describe('the Short link with an older core', () => {
  const make = () => screen.findByRole('button', { name: 'Kısa link oluştur' });

  it("goes to the page with the UTM tags, named after the News's slug", async () => {
    const user = open();
    await user.click(await make());
    expect(urls.create).toHaveBeenCalledWith({ url: TARGET, alias: 'bahar' });
    const address = await screen.findByLabelText('Kısa link');
    expect(address).toHaveValue('https://skyl.app/bahar');
    expect(address).toHaveFocus();
  });

  it('is the one made before, never a second', async () => {
    urls.listMine.mockResolvedValue([link]);
    open();
    expect(await screen.findByLabelText('Kısa link')).toHaveValue('https://skyl.app/bahar');
    expect(screen.queryByRole('button', { name: 'Kısa link oluştur' })).not.toBeInTheDocument();
  });

  it('is found when the answer was lost', async () => {
    urls.create.mockRejectedValue(new TypeError('Failed to fetch'));
    urls.listMine.mockResolvedValueOnce([]).mockResolvedValueOnce([]).mockResolvedValue([link]);
    const user = open();
    await user.click(await make());
    expect(await screen.findByLabelText('Kısa link')).toHaveValue('https://skyl.app/bahar');
    expect(urls.create).toHaveBeenCalledTimes(1);
  });

  // The name may be a deleted link's or another page's: its address is not this News's to share
  it('takes another name when the slug is in use, and never shows that address', async () => {
    urls.availability.mockImplementation((alias) =>
      Promise.resolve({ alias, available: alias !== 'bahar', reason: 'taken' }),
    );
    const user = open();
    expect(await screen.findByText(/^Bu ad kullanılıyor/)).toBeInTheDocument();
    expect(screen.getByText('Başka bir ad yaz.')).toBeInTheDocument();
    const drawer = screen.getByRole('dialog', { name: 'Instagram için hazırla' });
    expect(drawer).not.toHaveTextContent('skyl.app');
    for (const field of within(drawer).getAllByRole<HTMLInputElement>('textbox')) {
      expect(field.value).not.toContain('skyl.app');
    }
    expect(await make()).toBeDisabled();
    await user.type(screen.getByLabelText('Kısa ad'), '-ig');
    await waitFor(async () => expect(await make()).toBeEnabled());
    urls.create.mockRejectedValue(new ProblemError(409, 'x'));
    await user.click(await make());
    expect(urls.create).toHaveBeenCalledWith({ url: TARGET, alias: 'bahar-ig' });
    expect(await screen.findByText('Bu kısa ad alınmış; başka bir ad seç.')).toBeInTheDocument();
  });

  it("is the page's own address for who may not make one", async () => {
    can = {};
    open();
    expect(await screen.findByLabelText('Sayfa adresi')).toHaveValue(TARGET);
    expect(screen.getByText('Kısa link oluşturma yetkin yok.')).toBeInTheDocument();
    expect(urls.listMine).not.toHaveBeenCalled();
  });

  it('is not offered to a News without a page', async () => {
    preview.mockResolvedValue({ ...NEWS, canonicalUrl: '' } as never);
    open();
    const drawer = await screen.findByRole('dialog', { name: 'Instagram için hazırla' });
    expect(await within(drawer).findByText('Bu kaydın web sayfası yok.')).toBeInTheDocument();
  });
});
