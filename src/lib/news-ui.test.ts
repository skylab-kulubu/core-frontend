import { ProblemError } from '@/lib/api/core';
import type { NewsCapabilities, NewsSummary, NewsView } from '@/lib/api/news';
import {
  canCreateNews,
  hasDraftOverLive,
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
