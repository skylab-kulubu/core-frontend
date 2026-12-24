import type { ShortUrl } from '@/lib/api/urls';
import {
  INSTAGRAM_SHAPES,
  aliasOfSlug,
  captionCount,
  captionOf,
  captionProblem,
  centreCrop,
  hashtagsOf,
  instagramTarget,
  linkTo,
  withoutExif,
} from './instagram';

describe('centreCrop', () => {
  const { portrait, square } = INSTAGRAM_SHAPES;
  it('cuts the sides of a wide picture and the ends of a tall one, from the middle', () => {
    expect(centreCrop(4000, 1350, portrait)).toEqual({ x: 1460, y: 0, w: 1080, h: 1350 });
    expect(centreCrop(1080, 1920, square)).toEqual({ x: 0, y: 420, w: 1080, h: 1080 });
  });
  it('takes a small picture whole on its short side', () => {
    expect(centreCrop(200, 100, square)).toEqual({ x: 50, y: 0, w: 100, h: 100 });
  });
});

describe('withoutExif', () => {
  const app0 = [0xff, 0xe0, 0, 4, 1, 2];
  const exif = [0xff, 0xe1, 0, 6, 0x45, 0x78, 0x69, 0x66];
  const icc = [0xff, 0xe2, 0, 3, 9];
  // The scan's own data may hold the bytes of a marker; it is left alone
  const scan = [0xff, 0xda, 0, 2, 7, 0xff, 0xe1, 0, 2, 0xff, 0xd9];
  it('drops the EXIF segments and nothing else', () => {
    expect([
      ...withoutExif(new Uint8Array([0xff, 0xd8, ...app0, ...exif, ...icc, ...exif, ...scan])),
    ]).toEqual([0xff, 0xd8, ...app0, ...icc, ...scan]);
  });
  it('leaves a JPEG without EXIF as it is', () => {
    const plain = [0xff, 0xd8, ...app0, ...scan];
    expect([...withoutExif(new Uint8Array(plain))]).toEqual(plain);
  });
});

describe('the text', () => {
  it('is the title, the summary and the tags', () => {
    expect(
      captionOf({ title: ' Başlık ', summary: 'Özet', tags: ['yapay zekâ', 'Işık', 'IŞIK'] }),
    ).toBe('Başlık\n\nÖzet\n\n#yapayzekâ #Işık');
    expect(captionOf({ title: 'Başlık', summary: '', tags: null })).toBe('Başlık');
  });
  it('makes a hashtag of letters, digits and _ alone', () => {
    expect(hashtagsOf(['#e-spor', 'ar_ge 2026', '!'])).toEqual(['#espor', '#ar_ge2026']);
  });
  it('counts an emoji as more than one character', () => {
    expect(captionCount('a👩‍🚀').length).toBe(6);
  });
  it('takes 2.200 characters and 30 hashtags, not one more', () => {
    expect(captionProblem('a'.repeat(2200))).toBeNull();
    expect(captionProblem('a'.repeat(2203))).toBe('Metin 3 karakter uzun.');
    expect(captionProblem('#a '.repeat(30))).toBeNull();
    expect(captionProblem('#a'.repeat(31))).toBe('En çok 30 etiket olabilir.');
  });
});

describe('the Short link', () => {
  const target = instagramTarget('https://yildizskylab.com/haberler/bahar?dil=tr', 'bahar');
  it('goes to the page with the UTM tags', () => {
    expect(target).toBe(
      'https://yildizskylab.com/haberler/bahar?dil=tr&utm_source=instagram&utm_medium=social&utm_campaign=bahar',
    );
  });
  it("is named after the slug, in core's 64 characters", () => {
    expect(aliasOfSlug('bahar')).toBe('bahar');
    expect(aliasOfSlug(`${'a'.repeat(63)}-uzun`)).toBe('a'.repeat(63));
  });
  it('is found again by its address, never a link a Form manages', () => {
    const row = (over: Partial<ShortUrl>) => ({ id: '1', alias: 'x', url: target, ...over });
    const rows = [row({ formId: 'f' }), row({ url: 'https://a.example' }), row({ id: '3' })];
    expect(linkTo(rows as ShortUrl[], target)?.id).toBe('3');
    expect(linkTo(rows.slice(0, 2) as ShortUrl[], target)).toBeNull();
  });
});
