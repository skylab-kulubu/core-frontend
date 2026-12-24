import { ProblemError } from '@/lib/api/core';
import type {
  NewsCapabilities,
  NewsEvent,
  NewsSiteRequest,
  NewsSummary,
  NewsSurfaceOutcome,
  NewsVersion,
  NewsView,
} from '@/lib/api/news';
import {
  NEWS_EVENT_LABEL,
  asksSite,
  asksSiteTodo,
  canCreateNews,
  diffValueText,
  droppedSitesText,
  eventTone,
  featuredCountText,
  hasDraftOverLive,
  isOverdue,
  noneAccepted,
  outcomeText,
  sameWaiting,
  unaskedSites,
  withSites,
  leftSites,
  newsTabsFor,
  newsTodoRows,
  personName,
  queueKindOf,
  queueViewsFor,
  removableImages,
  showsHealth,
  showsQueue,
  showsSiteRequests,
  showsSites,
  siteRequestReason,
  siteTodoRow,
  surfaceNamer,
  surfaceOptions,
  todoViewsFor,
  waitedText,
  waitingSince,
  isStaleNews,
  listViewsFor,
  matchesFilter,
  newsBase,
  newsCapabilities,
  newsFieldName,
  newsProblemMessage,
  showsNews,
  summaryStatus,
  teamLabel,
  viewStatuses,
} from './news-ui';

const OFF: NewsCapabilities = {
  mode: 'on',
  writableTeams: [],
  reviewTeams: [],
  canApprove: false,
  canManage: false,
  canReadAll: false,
  surfaces: [],
};
const TEAM = { id: 'g1', code: 'AIRLAB', path: '/UYELER/ARGE/AIRLAB' };

describe('who has News to do', () => {
  it('reads the capabilities only while the switch is on', () => {
    expect(newsCapabilities({ status: 'loading' })).toBeNull();
    expect(newsCapabilities({ status: 'failed' })).toBeNull();
    expect(newsCapabilities({ status: 'ready', data: {} })).toBeNull();
    expect(
      newsCapabilities({ status: 'ready', data: { news: { ...OFF, mode: 'off' } } }),
    ).toBeNull();
    expect(newsCapabilities({ status: 'ready', data: { news: OFF } })).toBe(OFF);
  });

  it('shows the area to a writer, an approver, a manager and a reader of all', () => {
    expect(showsNews(OFF)).toBe(false);
    expect(showsNews(null)).toBe(false);
    expect(showsNews({ ...OFF, writableTeams: [{ ...TEAM, basis: 'member' }] })).toBe(true);
    expect(showsNews({ ...OFF, canApprove: true })).toBe(true);
    expect(showsNews({ ...OFF, canReadAll: true })).toBe(true);
  });

  it('lets a writer or a manager start one; DK only reads', () => {
    expect(canCreateNews({ ...OFF, canReadAll: true })).toBe(false);
    expect(canCreateNews({ ...OFF, canManage: true })).toBe(true);
    expect(canCreateNews({ ...OFF, writableTeams: [{ ...TEAM, basis: 'leader' }] })).toBe(true);
  });

  it('lists every News for YK and DK; a Leader’s Teams and their own; a member’s own', () => {
    expect(listViewsFor({ ...OFF, canReadAll: true })).toEqual(['all']);
    expect(listViewsFor({ ...OFF, reviewTeams: [TEAM] })).toEqual(['team', 'mine']);
    expect(listViewsFor(OFF)).toEqual(['mine']);
  });
});

describe('status', () => {
  const summary = (over: Partial<NewsSummary>) =>
    ({ state: 'draft', live: false, ...over }) as NewsSummary;

  it('names what waits first, then whether it went out', () => {
    expect(summaryStatus(summary({}))).toBe('draft');
    expect(summaryStatus(summary({ pendingState: 'leader_review' }))).toBe('leader');
    expect(summaryStatus(summary({ pendingState: 'in_review', live: true }))).toBe('review');
    expect(summaryStatus(summary({ pendingState: 'approved' }))).toBe('scheduled');
    expect(summaryStatus(summary({ state: 'live', live: true }))).toBe('live');
    expect(summaryStatus(summary({ state: 'trashed' }))).toBe('trashed');
    expect(hasDraftOverLive(summary({ live: true }))).toBe(true);
    expect(hasDraftOverLive(summary({ state: 'live', live: true }))).toBe(false);
  });

  it('filters by the list’s views', () => {
    const waiting = summary({ pendingState: 'in_review' });
    expect(matchesFilter(waiting, 'waiting')).toBe(true);
    expect(matchesFilter(waiting, 'draft')).toBe(false);
    expect(matchesFilter(summary({ live: true }), 'draft')).toBe(true);
    expect(matchesFilter(summary({ live: true }), 'live')).toBe(true);
    expect(matchesFilter(summary({ pendingState: 'approved' }), 'scheduled')).toBe(true);
  });

  it('says where a record stands with its readers and when its publication fails', () => {
    const view = (over: Partial<NewsView>) =>
      ({ state: 'draft', publication: 'none', pending: null, ...over }) as NewsView;
    expect(viewStatuses(view({}))).toEqual(['draft']);
    expect(
      viewStatuses(
        view({ publication: 'live', pending: { state: 'in_review' } as NewsView['pending'] }),
      ),
    ).toEqual(['review', 'live']);
    expect(viewStatuses(view({ publication: 'expired' }))).toEqual(['expired']);
    expect(viewStatuses(view({ publication: 'unpublished' }))).toEqual(['unpublished']);
    expect(viewStatuses(view({ publication: 'archived' }))).toEqual(['archived']);
    expect(
      viewStatuses(
        view({
          publication: 'live',
          inscribed: { state: 'none', failingSince: '2026-12-04T10:00:00Z' },
        }),
      ),
    ).toEqual(['live', 'failing']);
  });
});

describe('words', () => {
  it('keeps each kind under its own address', () => {
    expect(newsBase('haber')).toBe('/news');
    expect(newsBase('duyuru')).toBe('/announcements');
  });

  it('names a Team by its Turkish name, and the club as SKY LAB', () => {
    expect(teamLabel({ code: 'AIRLAB', displayName: { tr: 'Yapay Zekâ' } })).toBe('Yapay Zekâ');
    expect(teamLabel({ code: 'AIRLAB' })).toBe('AIRLAB');
    expect(teamLabel(null)).toBe('SKY LAB');
  });

  it('says core’s refusals in Turkish, with the field where it helps', () => {
    const refusal = (status: number, code: string, field?: string) =>
      new ProblemError(status, 'x', { code, fields: field ? { field } : {} });
    expect(newsProblemMessage(refusal(412, 'news_version_conflict'), 'x')).toBe(
      'Bu kayıt başka bir yerde değişti. Yenileyip devam et.',
    );
    expect(newsProblemMessage(refusal(409, 'news_featured_limit'), 'x')).toMatch(/en çok 5/);
    expect(newsProblemMessage(refusal(422, 'news_incomplete', 'summary'), 'x')).toBe(
      'Göndermek için eksik: özet.',
    );
    expect(newsProblemMessage(refusal(422, 'news_field_invalid', 'seo.metaTitle'), 'x')).toBe(
      'Arama ve paylaşım geçersiz ya da çok uzun.',
    );
    expect(newsProblemMessage(refusal(422, 'news_link_invalid', 'links[1].url'), 'x')).toBe(
      'Bağlantılar: adres https://, http:// ya da mailto: ile başlamalı.',
    );
    expect(newsProblemMessage(refusal(422, 'news_alt_required', 'cover.alt'), 'x')).toBe(
      'Kapak görselinin açıklamasını yaz.',
    );
    // A bare 412 is the same conflict
    expect(newsProblemMessage(new ProblemError(412, 'Precondition Failed'), 'x')).toMatch(
      /değişti/,
    );
    expect(newsFieldName('nope')).toBeUndefined();
  });

  it('knows a refusal that needs the record read again', () => {
    expect(isStaleNews(new ProblemError(412, 'x'))).toBe(true);
    expect(isStaleNews(new ProblemError(409, 'x', { code: 'news_version_changed' }))).toBe(true);
    expect(isStaleNews(new ProblemError(409, 'x', { code: 'news_not_pending' }))).toBe(true);
    expect(isStaleNews(new ProblemError(409, 'x', { code: 'news_featured_limit' }))).toBe(false);
  });
});

describe('ticket 15: the queue, the statuses with publication, the history', () => {
  const caps = (over: Partial<NewsCapabilities>): NewsCapabilities => ({
    mode: 'on',
    writableTeams: [],
    reviewTeams: [],
    canApprove: false,
    canManage: false,
    canReadAll: false,
    surfaces: [],
    ...over,
  });
  const team = { id: 'g', code: 'AIRLAB', path: '/UYELER/ARGE/AIRLAB' };

  it('reads the queue YK, ADMIN and DK see, and a Leader’s review', () => {
    expect(queueViewsFor(caps({ canApprove: true, canManage: true, canReadAll: true }))).toEqual([
      'queue',
      'review',
    ]);
    expect(queueViewsFor(caps({ canReadAll: true }))).toEqual(['all']);
    expect(queueViewsFor(caps({ reviewTeams: [team] }))).toEqual(['review']);
    expect(queueViewsFor(caps({ writableTeams: [{ ...team, basis: 'member' }] }))).toEqual([]);
    expect(showsQueue(caps({ reviewTeams: [team] }))).toBe(true);
    expect(showsQueue(caps({ writableTeams: [{ ...team, basis: 'member' }] }))).toBe(false);
    expect(showsHealth(caps({ canReadAll: true }))).toBe(true);
    expect(showsHealth(caps({ reviewTeams: [team] }))).toBe(false);
    expect(newsTabsFor(caps({ reviewTeams: [team] })).map((tab) => tab.label)).toEqual([
      'Haberler',
      'Duyurular',
      'Onay bekleyenler',
    ]);
    expect(newsTabsFor(null).map((tab) => tab.href)).toEqual(['/news', '/announcements']);
    expect(todoViewsFor(caps({ canReadAll: true }))).toEqual([]);
    expect(todoViewsFor(caps({ canApprove: true }))).toEqual(['queue', 'review']);
  });

  it('says where a row stands with its readers when core says it, else whether it went out', () => {
    const base = { state: 'live' as const, live: true };
    expect(summaryStatus({ ...base, publication: 'expired' })).toBe('expired');
    expect(summaryStatus({ ...base, publication: 'unpublished' })).toBe('unpublished');
    expect(summaryStatus({ ...base, publication: 'archived', pendingState: 'in_review' })).toBe(
      'archived',
    );
    expect(summaryStatus({ ...base, publication: 'live', pendingState: 'in_review' })).toBe(
      'review',
    );
    expect(summaryStatus({ state: 'draft', live: false, publication: 'none' })).toBe('draft');
    // An older core: no publication
    expect(summaryStatus(base)).toBe('live');
    expect(hasDraftOverLive({ state: 'draft', live: true, publication: 'expired' })).toBe(false);
  });

  it('keeps those taken off the sites in their own view, not among the live', () => {
    const expired = { state: 'live', live: true, publication: 'expired' } as NewsSummary;
    expect(matchesFilter(expired, 'live')).toBe(false);
    expect(matchesFilter(expired, 'ended')).toBe(true);
    const live = { state: 'live', live: true, publication: 'live' } as NewsSummary;
    expect(matchesFilter(live, 'live')).toBe(true);
    expect(matchesFilter(live, 'ended')).toBe(false);
  });

  it('counts a wait from the Leader’s forward for YK, from the submission for the Leader', () => {
    const pending = {
      id: 'v',
      number: 2,
      state: 'in_review' as const,
      title: 't',
      surfaces: [],
      emailRequested: false,
      changeNote: '',
      submittedAt: '2026-12-01T10:00:00Z',
      leaderReviewedAt: '2026-12-02T10:00:00Z',
    };
    expect(waitingSince(pending)).toBe('2026-12-02T10:00:00Z');
    expect(waitingSince({ ...pending, state: 'leader_review' })).toBe('2026-12-01T10:00:00Z');
    const now = new Date('2026-12-04T11:00:00Z');
    expect(waitedText('2026-12-04T10:30:00Z', now)).toBe('30 dk');
    expect(waitedText('2026-12-03T10:00:00Z', now)).toBe('25 sa');
    expect(waitedText('2026-12-02T10:00:00Z', now)).toBe('2 gün');
    expect(isOverdue('2026-12-02T10:00:00Z', now)).toBe(true);
    expect(isOverdue('2026-12-03T10:00:00Z', now)).toBe(false);
    expect(queueKindOf({ pendingState: 'in_review' })).toBe('approval');
    expect(queueKindOf({ pendingState: 'approved' })).toBeNull();
  });

  it('builds the home page’s lines, a late one as a warning', () => {
    const now = new Date('2026-12-04T11:00:00Z');
    const lines = newsTodoRows(
      [
        {
          state: 'in_review',
          pendingState: 'in_review',
          pending: {
            id: 'a',
            number: 1,
            state: 'in_review',
            title: '',
            surfaces: [],
            emailRequested: false,
            changeNote: '',
            submittedAt: '2026-12-01T10:00:00Z',
          },
        },
        { state: 'in_review', pendingState: 'in_review' },
        { state: 'leader_review', pendingState: 'leader_review' },
        { state: 'trashed', pendingState: 'leader_review' },
      ],
      now,
    );
    expect(lines).toEqual([
      {
        key: 'news-approval',
        title: '2 haber ve duyuru onayını bekliyor',
        detail: '1 tanesi 48 saati geçti',
        href: '/news/queue?view=approval',
        tone: 'warning',
      },
      {
        key: 'news-review',
        title: '1 haber ve duyuru ön onayını bekliyor',
        detail: undefined,
        href: '/news/queue?view=review',
        tone: 'neutral',
      },
    ]);
  });

  it('names people core named, and a diff’s values shortly', () => {
    expect(personName({ a: { displayName: 'Ayşe' } }, 'a')).toBe('Ayşe');
    expect(personName({}, 'b')).toBe('—');
    expect(personName(undefined, undefined)).toBe('—');
    const names = (key: string) => ({ 'ana-site': 'Ana site' })[key] ?? key;
    expect(diffValueText('surfaces', ['ana-site', 'artlab'], names)).toBe('Ana site, artlab');
    expect(diffValueText('body', '<p>Bir <strong>iki</strong></p>')).toBe('Bir iki');
    expect(diffValueText('cover', { mediaId: 'm', alt: 'Sahne' })).toBe('Kapak: Sahne');
    expect(diffValueText('gallery', [{}, {}])).toBe('2 öğe');
    expect(diffValueText('cta', null)).toBe('—');
    expect(diffValueText('email', { requested: true })).toBe('E-posta istendi');
    expect(diffValueText('expiresAt', '2026-12-20T10:00:00Z')).toMatch(/20 Ara 2026/);
    expect(eventTone('approved')).toBe('success');
    expect(eventTone('rejected')).toBe('danger');
  });
});

describe('surface names', () => {
  it("names a surface from the capabilities, else from core's register, else by its key", () => {
    const register = [
      { key: 'ana-site', name: 'Ana site' },
      { key: 'skydays', name: 'SkyDays' },
    ];
    const name = surfaceNamer([{ key: 'ana-site', name: 'Ana site (core)' }], register);
    expect(name('ana-site')).toBe('Ana site (core)');
    expect(name('skydays')).toBe('SkyDays');
    expect(name('yeni-site')).toBe('yeni-site');
    expect(surfaceNamer(undefined, [])('artlab')).toBe('artlab');
    expect(surfaceNamer(undefined, register)('skydays')).toBe('SkyDays');
  });
});

describe('featured count', () => {
  const item = (id: string) => ({ id });
  it("says how many of the five are taken, the record decided left out (5'ten 3'ü dolu)", () => {
    expect(featuredCountText({ limit: 5, items: ['a', 'b', 'c'].map(item) })).toBe(
      "Öne çıkan: 5'ten 3'ü dolu.",
    );
    expect(featuredCountText({ limit: 5, items: ['a', 'b', 'c'].map(item) }, 'a')).toBe(
      "Öne çıkan: 5'ten 2'si dolu.",
    );
    expect(featuredCountText({ limit: 5, items: [item('a')] })).toBe("Öne çıkan: 5'ten 1'i dolu.");
    expect(featuredCountText({ limit: 5, items: [] })).toBe(
      'Öne çıkan kayıt yok (aynı anda en çok 5).',
    );
    expect(featuredCountText({ limit: 5, items: ['a', 'b', 'c', 'd', 'e'].map(item) })).toBe(
      "Öne çıkan: 5'ten 5'i de dolu; önce birinin öne çıkarmasını bitir.",
    );
    expect(featuredCountText(null)).toBeNull();
  });
});

describe('removable images', () => {
  it('lists every image the versions name once, with where it shows', () => {
    const version = (over: Partial<NewsView['live'] & object>) =>
      ({ cover: null, gallery: null, bodyImages: null, seo: null, ...over }) as NewsView['live'];
    const images = removableImages({
      live: version({
        cover: { mediaId: 'c', alt: 'Kapak' },
        gallery: [{ mediaId: 'g1' }, { mediaId: 'c' }],
        seo: { ogImageMediaId: 'c' },
      }),
      pending: version({ bodyImages: ['b'] }),
      draft: version({ gallery: [{ mediaId: 'g2' }] }),
    });
    expect(images).toEqual([
      { id: 'c', places: ['Kapak', 'Galeri', 'Paylaşım görseli'] },
      { id: 'g1', places: ['Galeri'] },
      { id: 'b', places: ['İçerik'] },
      { id: 'g2', places: ['Galeri'] },
    ]);
    expect(removableImages(null)).toEqual([]);
  });

  it("takes core's list of what every version links, older ones too, images only", () => {
    expect(
      removableImages({
        live: null,
        pending: null,
        draft: null,
        media: [
          { mediaId: 'c', roles: ['cover', 'og'] },
          { mediaId: 'old', roles: ['gallery'] },
          { mediaId: 'pdf', roles: ['attachment'] },
        ],
      }),
    ).toEqual([
      { id: 'c', places: ['Kapak', 'Paylaşım görseli'] },
      { id: 'old', places: ['Galeri'] },
    ]);
  });
});

describe('another Team’s site', () => {
  const ARTLAB = { key: 'artlab', name: 'ARTLAB' };
  const ARGE = { key: 'arge', name: 'AR-GE' };
  const ANA = { key: 'ana-site', name: 'Ana site' };
  const leads: NewsCapabilities = {
    ...OFF,
    writableTeams: [{ ...TEAM, basis: 'leader', surfaces: ['ana-site', 'artlab'] }],
    reviewTeams: [TEAM],
    surfaces: [ANA, ARTLAB],
    requestableSurfaces: [ARTLAB, ARGE],
    sites: [ARTLAB],
  };
  const yk: NewsCapabilities = {
    ...OFF,
    canApprove: true,
    canManage: true,
    canReadAll: true,
    surfaces: [ANA, ARTLAB, ARGE],
    requestableSurfaces: [],
    sites: [ARTLAB, ARGE],
  };
  const labels = (news: NewsCapabilities) => newsTabsFor(news).map((tab) => tab.label);

  it('opens the queue and the site to who answers for one; DK reads the requests; an older core has none', () => {
    expect(labels(leads)).toEqual(['Haberler', 'Duyurular', 'Onay bekleyenler', 'Sitemiz']);
    expect(labels(yk)).toContain('Ekip siteleri');
    const onlySite = { ...OFF, sites: [ARTLAB] };
    expect([showsNews(onlySite), showsQueue(onlySite), showsSites(onlySite)]).toEqual([
      true,
      true,
      true,
    ]);
    const dk = { ...OFF, canReadAll: true, sites: [] };
    expect([showsSiteRequests(dk), showsSites(dk)]).toEqual([true, false]);
    const older = { ...leads, sites: undefined, requestableSurfaces: undefined };
    expect([showsSiteRequests(older), showsSites(older)]).toEqual([false, false]);
    expect(labels(older)).toEqual(['Haberler', 'Duyurular', 'Onay bekleyenler']);
  });

  it('offers the other Teams’ sites and says which the Team has to ask', () => {
    expect(surfaceOptions(leads).map((row) => row.key)).toEqual(['ana-site', 'artlab', 'arge']);
    expect(surfaceOptions({ surfaces: [ANA] })).toEqual([ANA]);
    expect(asksSite('arge', leads, TEAM.id)).toBe(true);
    expect(asksSite('artlab', leads, TEAM.id)).toBe(false);
    expect(asksSite('ana-site', leads, TEAM.id)).toBe(false);
    // news:manage asks nobody; an older core names no Team's own surfaces
    expect(asksSite('arge', { ...leads, canManage: true }, TEAM.id)).toBe(false);
    expect(
      asksSite('arge', { ...leads, writableTeams: [{ ...TEAM, basis: 'leader' }] }, TEAM.id),
    ).toBe(false);
  });

  it('says what the approval does by core’s word, the answer only why', () => {
    const text = (answer: NewsSurfaceOutcome['answer'], drops: boolean) =>
      outcomeText({ answer, drops }, { state: 'declined', note: 'Konu dışı' });
    expect(text('not_needed', false)).toBeNull();
    expect(text('not_asked', false)).toBeNull();
    expect(text('accepted', false)).toBe('Site kabul etti.');
    expect(text('accepted', true)).toBe('Bu site artık haber alamıyor, burada yayımlanmaz.');
    expect(text('not_asked', true)).toBe('Bu siteye sorulmadı. Kabul etmezsen burada yayımlanmaz.');
    expect(text('declined', true)).toContain('Gerekçe: Konu dışı');
    const declined = (note: string) =>
      outcomeText({ answer: 'declined', drops: true }, { state: 'declined', note });
    expect(declined('Afiş uymuyor; yenisini gönderin.')).toBe(
      'Site geri çevirdi (Gerekçe: Afiş uymuyor; yenisini gönderin). Onaylarsan burada yayımlanmaz.',
    );
    expect(declined('Bekliyoruz...')).toContain('(Gerekçe: Bekliyoruz...). Onaylarsan');
    const outcomes: NewsSurfaceOutcome[] = [
      { surface: 'artlab', answer: 'waiting', drops: true, canAnswer: true },
      { surface: 'arge', answer: 'not_asked', drops: true, canAnswer: true },
      { surface: 'ana-site', answer: 'not_needed', drops: false, canAnswer: false },
    ];
    expect(noneAccepted(['artlab', 'arge'], outcomes)).toBe(true);
    expect(noneAccepted(['artlab', 'ana-site'], outcomes)).toBe(false);
    expect(noneAccepted(['artlab'], undefined)).toBe(false);
    expect(unaskedSites({ surfaceOutcomes: outcomes } as NewsVersion)).toEqual(['arge']);
  });

  it('takes the sites’ answers of the same version alone into the record shown', () => {
    const view = (id: string, over: object = {}) =>
      ({ pending: { id, state: 'in_review', title: id, ...over } }) as unknown as NewsView;
    const held = view('v1', { title: 'Yazılan' });
    const requests = [{ surface: 'artlab', state: 'accepted' }];
    expect(
      withSites(held, view('v1', { title: 'Başka', surfaceRequests: requests })).pending,
    ).toMatchObject({ title: 'Yazılan', surfaceRequests: requests });
    expect(withSites(held, view('v2'))).toBe(held);
    expect(withSites(held, view('v2'), { moved: true }).pending?.id).toBe('v2');
    expect(sameWaiting(held, view('v1', { state: 'approved' }))).toBe(false);
  });

  it('gives the reason, or says the News was taken off', () => {
    expect(siteRequestReason({ state: 'declined', note: 'Konu dışı' })).toBe('Gerekçe: Konu dışı');
    expect(siteRequestReason({ state: 'declined' })).toBe('Haber bu siteden kaldırıldı');
    expect(siteRequestReason({ state: 'removed' })).toBe('Haber bu siteden kaldırıldı');
    expect(siteRequestReason({ state: 'accepted' })).toBeNull();
  });

  it('names the sites the approval left out', () => {
    const name = surfaceNamer([ARTLAB, ARGE]);
    const detail = 'approved without the sites whose Leaders did not accept it: artlab, arge';
    expect(droppedSitesText({ count: 2, detail }, ['ana-site', 'artlab', 'arge'], name)).toBe(
      'Kabul edilmediği için şu sitelerde yayımlanmaz: ARTLAB, AR-GE',
    );
    expect(droppedSitesText({ count: 2 }, ['artlab'], name)).toBe('Kabul etmeyen 2 site çıkarıldı');
  });

  it('reads from the record which sites do not show the published version', () => {
    let row = 0;
    const event = (
      kind: string,
      versionNumber: number,
      over: Partial<NewsEvent> = {},
    ): NewsEvent => ({
      id: `e${(row += 1)}`,
      newsId: 'n1',
      kind,
      versionNumber,
      occurredAt: `2026-12-20T09:00:0${row % 10}Z`,
      source: 'panel',
      selfApproved: false,
      surfaces: ['artlab'],
      ...over,
    });
    const live = (number: number, approvedSurfaces: string[]) =>
      ({ publication: 'live', live: { number, approvedSurfaces } }) as unknown as NewsView;
    const declined = [
      event('surface_requested', 1),
      event('surface_declined', 1, { note: 'Konu dışı' }),
      event('surface_dropped', 1),
      event('approved', 1, { surfaces: ['ana-site'] }),
    ];
    expect(leftSites(live(1, ['ana-site']), declined)).toMatchObject([
      { surface: 'artlab', state: 'declined', note: 'Konu dışı' },
    ]);
    // Taken off later: the narrowing is a version of its own
    const removed = [
      event('surface_accepted', 1),
      event('approved', 1, { surfaces: ['ana-site', 'artlab'] }),
      event('surface_removed', 2),
    ];
    expect(leftSites(live(2, ['ana-site']), removed)).toMatchObject([
      { surface: 'artlab', state: 'removed' },
    ]);
    // Back on the site with a later approval, or a version still waiting: nothing to say
    const back = [...removed, event('surface_accepted', 3), event('approved', 3)];
    expect(leftSites(live(3, ['ana-site', 'artlab']), back)).toEqual([]);
    const waiting = [...back, event('surface_declined', 4)];
    expect(leftSites(live(3, ['ana-site', 'artlab']), waiting)).toEqual([]);
    expect(leftSites(live(1, ['ana-site']), [event('restricted', 1)])).toEqual([]);
    // Its only site took it off before its time: it came back as a draft
    const only = [event('approved', 1), event('surface_removed', 1), event('approval_dropped', 1)];
    expect(leftSites({ live: null, publication: 'none' }, only)).toMatchObject([
      { surface: 'artlab', state: 'removed' },
    ]);
  });

  it('puts what waits for the person’s site on their home page, not on YK’s', () => {
    const now = new Date('2026-12-23T12:00:00Z');
    const item = (state: string, askedAt: string, canAnswer = true) =>
      ({ state, askedAt, canAnswer }) as NewsSiteRequest;
    expect(asksSiteTodo(leads)).toBe(true);
    expect(asksSiteTodo(yk)).toBe(false);
    expect(asksSiteTodo({ ...leads, sites: undefined })).toBe(false);
    expect(siteTodoRow([item('accepted', '2026-12-23T09:00:00Z')], now)).toBeNull();
    expect(
      siteTodoRow(
        [item('waiting', '2026-12-20T09:00:00Z'), item('waiting', '2026-12-23T09:00:00Z')],
        now,
      ),
    ).toMatchObject({
      title: '2 haber ve duyuru sitende yayımlanmak için yanıtını bekliyor',
      detail: '1 tanesi 48 saati geçti',
      href: '/news/queue?view=site',
      tone: 'warning',
    });
  });

  it('says core’s site refusals and audit rows in Turkish', () => {
    for (const code of ['news_site_not_allowed', 'news_pin_limit', 'news_surface_not_accepted'])
      expect(newsProblemMessage(new ProblemError(409, 'x', { code }), 'yedek')).not.toBe('yedek');
    for (const kind of [
      'surface_requested',
      'surface_accepted',
      'surface_declined',
      'surface_dropped',
      'surface_removed',
      'surface_pinned',
      'surface_unpinned',
    ])
      expect(NEWS_EVENT_LABEL[kind]).toBeTruthy();
    expect(eventTone('surface_declined')).toBe('warning');
    expect(eventTone('surface_accepted')).toBe('success');
  });
});
