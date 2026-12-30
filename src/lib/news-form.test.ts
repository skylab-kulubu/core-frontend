import type { NewsVersion } from '@/lib/api/news';
import { toDatetimeLocal } from '@/lib/datetime-local';
import {
  EMPTY_NEWS_FORM,
  approvalBody,
  approvalTermsOf,
  versionTerms,
  bodyHasContent,
  bodyImageSources,
  bodyToHtml,
  createBody,
  fileLabel,
  formFromVersion,
  galleryWithoutAlt,
  isFeaturedNow,
  restrictBody,
  restrictTermsOf,
  linkHref,
  newsMergePatch,
  parseTags,
  payloadFromForm,
  shownBodyImages,
  submitBlockers,
  type NewsForm,
} from './news-form';

const PAGE = 'https://cdn.example/news/a/page.webp';

function version(over: Partial<NewsVersion> = {}): NewsVersion {
  return {
    id: 'v1',
    newsId: 'n1',
    number: 1,
    state: 'draft',
    createdAt: '2026-12-01T10:00:00Z',
    updatedAt: '2026-12-01T10:00:00Z',
    title: 'Hackathon',
    summary: 'Kazananlar',
    body: `<p>Metin</p><img src="${PAGE}" alt="Sahne">`,
    bodyImages: ['m-body'],
    cover: { mediaId: 'm-cover', alt: 'Kapak' },
    gallery: [{ mediaId: 'm-g1', alt: 'Ekip' }],
    attachments: [{ mediaId: 'm-f1', label: 'Program' }],
    links: [{ url: 'https://ornek.com', label: 'Kayıt' }],
    cta: { href: 'https://forms.example/a', label: 'Başvur' },
    eventId: 'e1',
    seasonId: null,
    formUrl: null,
    relatedTeamIds: ['t2'],
    tags: ['yarışma'],
    surfaces: ['ana-site', 'uygulama'],
    publishAt: null,
    expiresAt: '2026-12-20T09:00:00Z',
    featuredUntil: null,
    seo: null,
    credits: '',
    changeNote: '',
    ...over,
  };
}

const payload = (form: NewsForm, featured = false) => payloadFromForm(form, { featured });

describe('form and core’s fields', () => {
  it('reads a version back to the same fields it was written from: no change, no save', () => {
    const form = formFromVersion(version());
    const before = payload(form);
    expect(newsMergePatch(before, payload(formFromVersion(version())))).toEqual({});
    expect(before).toMatchObject({
      title: 'Hackathon',
      bodyImages: ['m-body'],
      cover: { mediaId: 'm-cover', alt: 'Kapak' },
      gallery: [{ mediaId: 'm-g1', alt: 'Ekip', caption: '' }],
      attachments: [{ mediaId: 'm-f1', label: 'Program' }],
      cta: { href: 'https://forms.example/a', label: 'Başvur' },
      eventId: 'e1',
      seasonId: null,
      formUrl: null,
      seo: null,
      expiresAt: '2026-12-20T09:00:00.000Z',
    });
    // featuredUntil is YK's: left out unless the writer may set it
    expect(before).not.toHaveProperty('featuredUntil');
    expect(payload(form, true)).toHaveProperty('featuredUntil', null);
  });

  it('patches only what changed: a list whole, a cleared field as null', () => {
    const form = formFromVersion(version());
    const before = payload(form);
    const after = payload({
      ...form,
      title: ' Hackathon 2026 ',
      eventId: '',
      gallery: [...form.gallery, { mediaId: 'm-g2', alt: '' }],
      tags: [],
    });
    expect(newsMergePatch(before, after)).toEqual({
      title: 'Hackathon 2026',
      eventId: null,
      gallery: [
        { mediaId: 'm-g1', alt: 'Ekip', caption: '' },
        { mediaId: 'm-g2', alt: '', caption: '' },
      ],
      tags: [],
    });
  });

  it('keeps half a link and half a button out of the write until both parts are there', () => {
    const form: NewsForm = {
      ...EMPTY_NEWS_FORM,
      title: 'T',
      links: [
        { url: 'ornek.com', label: '' },
        { url: 'ornek.com/b', label: 'B' },
      ],
      ctaHref: 'forms.example/x',
      ctaLabel: '',
    };
    expect(payload(form).links).toEqual([{ url: 'https://ornek.com/b', label: 'B' }]);
    expect(payload(form).cta).toBeNull();
    expect(payload({ ...form, ctaLabel: 'Başvur' }).cta).toEqual({
      href: 'https://forms.example/x',
      label: 'Başvur',
    });
  });

  it('writes the times in UTC and the search texts only when there are some', () => {
    const form: NewsForm = { ...EMPTY_NEWS_FORM, title: 'T', publishAt: '2026-12-10T09:30' };
    expect(payload(form).publishAt).toBe(new Date('2026-12-10T09:30+03:00').toISOString());
    expect(payload(form).seo).toBeNull();
    expect(payload({ ...form, metaTitle: ' Arama ' }).seo).toEqual({
      metaTitle: 'Arama',
      metaDescription: '',
    });
  });

  it('leaves the surfaces and a duyuru’s end to core on the first write when none are chosen', () => {
    const first = createBody(payload({ ...EMPTY_NEWS_FORM, title: 'T' }), 'duyuru', 'g1');
    expect(first).toMatchObject({ kind: 'duyuru', ownerTeamId: 'g1', title: 'T' });
    expect(first).not.toHaveProperty('surfaces');
    expect(first).not.toHaveProperty('expiresAt');
    const club = createBody(
      payload({ ...EMPTY_NEWS_FORM, title: 'T', surfaces: ['ana-site'] }),
      'haber',
      null,
    );
    expect(club).not.toHaveProperty('ownerTeamId');
    expect(club.surfaces).toEqual(['ana-site']);
  });
});

describe('the body’s pictures', () => {
  it('names the images the body still shows, and keeps those whose address it does not know', () => {
    const body = `<p>a</p><img src="${PAGE}" alt="x"><p>b</p>`;
    expect(bodyImageSources(body)).toEqual([PAGE]);
    expect(
      shownBodyImages(body, [
        { id: 'shown', url: PAGE },
        { id: 'gone', url: 'https://cdn.example/other.webp' },
        { id: 'unknown', url: '' },
      ]),
    ).toEqual(['shown', 'unknown']);
  });

  it('counts a body with only a picture as content', () => {
    expect(bodyHasContent(`<img src="${PAGE}" alt="x">`)).toBe(true);
    expect(bodyHasContent('<p></p>')).toBe(false);
    expect(bodyHasContent('<p>&nbsp; </p>')).toBe(false);
  });
});

describe('before sending', () => {
  it('says what keeps the draft from being sent, as core would', () => {
    expect(submitBlockers(EMPTY_NEWS_FORM, { kind: 'haber', published: false })).toEqual([
      'Başlık yaz.',
      'Özet yaz.',
      'İçerik yaz.',
      'En az bir yayın yeri seç.',
    ]);
    const ready = formFromVersion(version());
    expect(submitBlockers(ready, { kind: 'duyuru', published: false })).toEqual([]);
    expect(
      submitBlockers(
        { ...ready, cover: { mediaId: 'c', alt: ' ' }, expiresAt: '' },
        { kind: 'duyuru', published: true },
      ),
    ).toEqual([
      'Kapak görselinin açıklamasını yaz.',
      'Duyurunun bitiş tarihini seç.',
      'Değişiklik notu yaz.',
    ]);
  });

  it('warns of gallery photos without a text, never refuses them', () => {
    expect(
      galleryWithoutAlt({
        ...EMPTY_NEWS_FORM,
        gallery: [{ mediaId: 'a' }, { mediaId: 'b', alt: 'x' }],
      }),
    ).toBe(1);
  });
});

describe('text helpers', () => {
  it('opens a plain-text body as paragraphs, and HTML as it is', () => {
    expect(bodyToHtml('Merhaba\nkulüp\n\n3 < 5 & 5 > 3')).toBe(
      '<p>Merhaba<br>kulüp</p><p>3 &lt; 5 &amp; 5 &gt; 3</p>',
    );
    expect(bodyToHtml('<p>Zaten <strong>HTML</strong></p>')).toBe(
      '<p>Zaten <strong>HTML</strong></p>',
    );
    expect(bodyToHtml(undefined)).toBe('');
  });

  it('splits tags once each', () => {
    expect(parseTags(' etkinlik, ,Etkinlik, duyuru ')).toEqual(['etkinlik', 'duyuru']);
  });

  it('gives a link typed without a scheme https://, and leaves the others to core', () => {
    expect(linkHref(' ornek.com/a ')).toBe('https://ornek.com/a');
    expect(linkHref('localhost:3000/x')).toBe('https://localhost:3000/x');
    expect(linkHref('mailto:yk@ornek.com')).toBe('mailto:yk@ornek.com');
    expect(linkHref('javascript:alert(1)')).toBe('javascript:alert(1)');
    expect(linkHref('')).toBe('');
  });

  it('labels a file by its name without the extension', () => {
    expect(fileLabel('Etkinlik programı.pdf')).toBe('Etkinlik programı');
    expect(fileLabel('.pdf')).toBe('.pdf');
  });
});

describe('YK’s terms', () => {
  it('opens an approved version with what readers get: the surfaces, the time and the featuring YK set', () => {
    const approved = version({
      state: 'live',
      approval: 'approved',
      surfaces: ['ana-site', 'uygulama', 'artlab'],
      approvedSurfaces: ['ana-site'],
      publishAt: '2026-12-08T09:00:00Z',
      approvedPublishAt: undefined,
      publishedAt: '2026-12-05T10:00:00Z',
      featuredUntil: null,
      approvedFeaturedUntil: '2026-12-12T10:00:00Z',
    });
    expect(versionTerms(approved)).toEqual({
      surfaces: ['ana-site'],
      publishAt: '2026-12-05T10:00:00Z',
      featuredUntil: '2026-12-12T10:00:00Z',
    });
    expect(
      versionTerms({ ...approved, featuredEndedAt: '2026-12-12T10:00:00Z' }).featuredUntil,
    ).toBeNull();
    // A version not approved shows what it asked
    expect(versionTerms(version()).surfaces).toEqual(['ana-site', 'uygulama']);
    expect(formFromVersion(approved).surfaces).toEqual(['ana-site']);
  });

  it('leaves the change note of a version that went on behind: core does', () => {
    expect(
      formFromVersion(version({ state: 'live', changeNote: 'Tarih düzeltildi' })).changeNote,
    ).toBe('');
    expect(formFromVersion(version({ state: 'in_review', changeNote: 'x' })).changeNote).toBe('');
    expect(formFromVersion(version({ changeNote: 'Yazılıyor' })).changeNote).toBe('Yazılıyor');
  });

  it('sends with an approval only the terms YK changed', () => {
    const asked = approvalTermsOf(
      version({ surfaces: ['ana-site', 'uygulama'], featuredUntil: null }),
    );
    expect(approvalBody(asked, asked)).toEqual({});
    expect(
      approvalBody(asked, { ...asked, surfaces: ['uygulama'], featuredUntil: '2026-12-10T18:00' }),
    ).toEqual({
      surfaces: ['uygulama'],
      featuredUntil: new Date('2026-12-10T18:00+03:00').toISOString(),
    });
    // Never a surface it did not ask for; a time cleared is null (at once)
    const timed = approvalTermsOf(version({ publishAt: '2026-12-08T09:00:00Z' }));
    expect(
      approvalBody(timed, { ...timed, surfaces: [...timed.surfaces, 'artlab'], publishAt: '' }),
    ).toEqual({
      publishAt: null,
    });
  });
});

describe('narrowing the live record (ticket 15)', () => {
  const live = (over: Partial<NewsVersion> = {}) =>
    ({
      surfaces: ['ana-site', 'uygulama', 'artlab'],
      approvedSurfaces: ['ana-site', 'uygulama'],
      expiresAt: '2026-12-20T10:00:00Z',
      ...over,
    }) as NewsVersion;

  it('starts from what readers get: YK’s surfaces, the end', () => {
    expect(restrictTermsOf(live())).toEqual({
      surfaces: ['ana-site', 'uygulama'],
      expiresAt: toDatetimeLocal('2026-12-20T10:00:00Z'),
      endFeatured: false,
    });
  });

  it('sends only what changed, and nothing when nothing did', () => {
    const current = restrictTermsOf(live());
    expect(restrictBody(current, current)).toBeNull();
    expect(restrictBody(current, { ...current, surfaces: ['ana-site'] }, ' yanlış site ')).toEqual({
      surfaces: ['ana-site'],
      note: 'yanlış site',
    });
    expect(restrictBody(current, { ...current, expiresAt: '2026-12-10T10:00' })).toEqual({
      expiresAt: new Date('2026-12-10T10:00+03:00').toISOString(),
    });
    expect(restrictBody(current, { ...current, endFeatured: true })).toEqual({ endFeatured: true });
  });

  it('knows a featuring that still runs', () => {
    const now = new Date('2026-12-05T10:00:00Z');
    expect(
      isFeaturedNow(
        live({ approval: 'approved', approvedFeaturedUntil: '2026-12-06T10:00:00Z' }),
        now,
      ),
    ).toBe(true);
    // YK took the featuring off at the approval: the version's own wish is not a featuring
    expect(
      isFeaturedNow(live({ approval: 'approved', featuredUntil: '2026-12-06T10:00:00Z' }), now),
    ).toBe(false);
    expect(
      isFeaturedNow(
        live({
          approvedFeaturedUntil: '2026-12-06T10:00:00Z',
          featuredEndedAt: '2026-12-05T09:00:00Z',
        }),
        now,
      ),
    ).toBe(false);
    expect(
      isFeaturedNow(
        live({ approval: 'approved', approvedFeaturedUntil: '2026-12-04T10:00:00Z' }),
        now,
      ),
    ).toBe(false);
    expect(isFeaturedNow(live(), now)).toBe(false);
  });
});
