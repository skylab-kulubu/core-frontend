/** @jest-environment node */

import { safePath, upstreamFor } from '@/lib/bff/upstreams';
import { saveEnv } from '@/test/server/env';

const CORE = 'https://api.yildizskylab.com';

describe('upstreamFor: core', () => {
  it('passes a core path and its query on unchanged', () => {
    expect(upstreamFor('GET', '/api/bff/core/v1/events', '?status=draft&q=a%20b', CORE)).toEqual({
      api: 'core',
      url: 'https://api.yildizskylab.com/v1/events?status=draft&q=a%20b',
    });
    expect(upstreamFor('PATCH', '/api/bff/core/v1/news/n1/draft', '', CORE)).toEqual({
      api: 'core',
      url: 'https://api.yildizskylab.com/v1/news/n1/draft',
    });
  });

  it('passes a Team’s report, a member’s card and its files on', () => {
    for (const path of [
      '/v1/workspaces/t1/report',
      '/v1/workspaces/t1/members/u1/progress',
      '/v1/workspaces/t1/exports/attendance.xlsx',
      '/v1/workspaces/t1/status-updates',
      '/v1/club/workspaces',
      '/v1/club/workspaces.csv',
    ]) {
      expect(upstreamFor('GET', `/api/bff/core${path}`, '?season=s1&scope=cv', CORE)).toEqual({
        api: 'core',
        url: `https://api.yildizskylab.com${path}?season=s1&scope=cv`,
      });
    }
  });

  it('keeps an id the page encoded as it was encoded', () => {
    const answer = upstreamFor(
      'GET',
      '/api/bff/core/v1/urls/availability',
      '?alias=a%20b%26c',
      CORE,
    );
    expect(answer).toEqual({
      api: 'core',
      url: 'https://api.yildizskylab.com/v1/urls/availability?alias=a%20b%26c',
    });
    expect(upstreamFor('GET', '/api/bff/core/v1/teams/%C3%A7ay/members', '', CORE)).toEqual({
      api: 'core',
      url: 'https://api.yildizskylab.com/v1/teams/%C3%A7ay/members',
    });
  });

  it.each([
    ['GET', '/v1/workspaces/g1/minutes', '?q=%C3%A7%C3%B6z%C3%BCm&season=s1'],
    ['GET', '/v1/workspaces/g1/meetings/m1/minutes', ''],
    ['PUT', '/v1/workspaces/g1/meetings/m1/minutes', ''],
    ['POST', '/v1/workspaces/g1/meetings/m1/minutes/publish', ''],
    ['POST', '/v1/workspaces/g1/meetings/m1/minutes/action-items', ''],
  ])('passes the minutes’ %s %s on', (method, path, search) => {
    expect(upstreamFor(method, `/api/bff/core${path}`, search, CORE)).toEqual({
      api: 'core',
      url: `${CORE}${path}${search}`,
    });
  });

  it.each([
    ['GET', '/v1/workspaces/g1/polls', '?archived=true'],
    ['POST', '/v1/workspaces/g1/polls', ''],
    ['GET', '/v1/workspaces/g1/polls/p1', ''],
    ['PATCH', '/v1/workspaces/g1/polls/p1', ''],
    ['POST', '/v1/workspaces/g1/polls/p1/close', ''],
    ['POST', '/v1/workspaces/g1/polls/p1/archive', ''],
    ['POST', '/v1/workspaces/g1/polls/p1/restore', ''],
    ['PUT', '/v1/workspaces/g1/polls/p1/vote', ''],
    ['POST', '/v1/workspaces/g1/polls/p1/options', ''],
    ['DELETE', '/v1/workspaces/g1/polls/p1/options/o1', ''],
    ['POST', '/v1/workspaces/g1/polls/p1/options/o1/to-task', ''],
  ])('passes a poll’s %s %s on', (method, path, search) => {
    expect(upstreamFor(method, `/api/bff/core${path}`, search, CORE)).toEqual({
      api: 'core',
      url: `${CORE}${path}${search}`,
    });
  });

  it.each([
    ['GET', '/v1/workspaces/g1/notices', '?archived=true'],
    ['POST', '/v1/workspaces/g1/notices', ''],
    ['PATCH', '/v1/workspaces/g1/notices/n1', ''],
    ['DELETE', '/v1/workspaces/g1/notices/n1', ''],
  ])('passes a notice’s %s %s on', (method, path, search) => {
    expect(upstreamFor(method, `/api/bff/core${path}`, search, CORE)).toEqual({
      api: 'core',
      url: `${CORE}${path}${search}`,
    });
  });

  it.each([
    ['GET', '/v1/workspaces/g1/courses', '?archived=true'],
    ['POST', '/v1/workspaces/g1/courses', ''],
    ['PATCH', '/v1/workspaces/g1/courses/c1', ''],
    ['POST', '/v1/workspaces/g1/courses/c1/modules', ''],
    ['GET', '/v1/workspaces/g1/courses/c1/progress', '?scope=cv'],
    ['PATCH', '/v1/workspaces/g1/modules/m1', ''],
    ['PUT', '/v1/workspaces/g1/modules/m1/progress', ''],
    ['DELETE', '/v1/workspaces/g1/modules/m1/progress', ''],
    ['GET', '/v1/workspaces/g1/resources', '?q=cnn&archived=true'],
    ['POST', '/v1/workspaces/g1/resources', ''],
    ['GET', '/v1/workspaces/g1/resources/r1', ''],
    ['PATCH', '/v1/workspaces/g1/resources/r1', ''],
    ['POST', '/v1/workspaces/g1/resources/r1/link', ''],
  ])('passes learning’s %s %s on', (method, path, search) => {
    expect(upstreamFor(method, `/api/bff/core${path}`, search, CORE)).toEqual({
      api: 'core',
      url: `${CORE}${path}${search}`,
    });
  });

  it('builds on a base with a path of its own (local development through /sandbox-api)', () => {
    expect(
      upstreamFor('GET', '/api/bff/core/v1/events', '', 'http://localhost:3000/sandbox-api'),
    ).toEqual({ api: 'core', url: 'http://localhost:3000/sandbox-api/v1/events' });
  });

  it.each(['/api/bff/core/v2/events', '/api/bff/core/health', '/api/bff/core/api/forms/f1/meta'])(
    'refuses %s: only /v1/ is core’s API',
    (path) => {
      expect(upstreamFor('GET', path, '', CORE)).toEqual({ refused: 404 });
    },
  );

  it.each([
    '/api/bff/core/v1/metrics',
    '/api/bff/core/v1/metrics/',
    '/api/bff/core/v1/metrics/x',
    '/api/bff/core/v1/METRICS',
    '/api/bff/core/v1/Metrics',
    '/api/bff/core/v1/%6detrics',
    '/api/bff/core/v1/%6Detrics',
    '/api/bff/core/v1/metrics;x',
  ])('refuses %s: internal only, however it is spelled', (path) => {
    expect(upstreamFor('GET', path, '', CORE)).toEqual({ refused: 404 });
  });

  it.each(['OPTIONS', 'TRACE', 'CONNECT', 'PROPFIND'])('refuses the method %s', (method) => {
    expect(upstreamFor(method, '/api/bff/core/v1/events', '', CORE)).toEqual({
      refused: 405,
      allow: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE'],
    });
  });

  it.each(['/api/bff/cms/api/news', '/api/bff/keycloak/x', '/api/bff', '/api/bffcore/v1/x'])(
    'refuses %s: no such API',
    (path) => {
      expect(upstreamFor('GET', path, '', CORE)).toEqual({ refused: 404 });
    },
  );
});

describe('upstreamFor: forms', () => {
  it.each([
    ['GET', '/api/forms/3f2a-11/meta', '/api/forms/3f2a-11/meta'],
    ['GET', '/api/admin/forms/3f2a-11', '/api/admin/forms/3f2a-11'],
    ['PUT', '/api/admin/forms/3f2a-11', '/api/admin/forms/3f2a-11'],
    ['GET', '/api/admin/forms/3f2a-11/metrics', '/api/admin/forms/3f2a-11/metrics'],
  ])('passes %s %s on', (method, path, upstreamPath) => {
    expect(upstreamFor(method, `/api/bff/forms${path}`, '', CORE)).toEqual({
      api: 'forms',
      url: `${CORE}${upstreamPath}`,
    });
  });

  it('sends the list on with the trailing slash Forms has always been called with', () => {
    expect(upstreamFor('GET', '/api/bff/forms/api/admin/forms', '?Page=1&Search=x', CORE)).toEqual({
      api: 'forms',
      url: `${CORE}/api/admin/forms/?Page=1&Search=x`,
    });
  });

  it.each([
    ['DELETE', '/api/admin/forms/f1', ['GET', 'HEAD', 'PUT']],
    ['POST', '/api/admin/forms', ['GET', 'HEAD']],
    ['PUT', '/api/forms/f1/meta', ['GET', 'HEAD']],
    ['POST', '/api/admin/forms/f1/metrics', ['GET', 'HEAD']],
  ])('refuses %s %s: the panel never sends it', (method, path, allow) => {
    expect(upstreamFor(method, `/api/bff/forms${path}`, '', CORE)).toEqual({ refused: 405, allow });
  });

  it.each([
    '/api/admin/forms/f1/responses',
    '/api/admin/forms/f1/collaborators',
    '/api/admin/users',
    '/api/forms/f1/responses',
    '/v1/events',
  ])('refuses %s: not a shape the panel calls', (path) => {
    expect(upstreamFor('GET', `/api/bff/forms${path}`, '', CORE)).toEqual({ refused: 404 });
  });
});

describe('upstreamFor: skynotify', () => {
  const API = 'https://notify.test';
  const ID = '0b9f1c52-6a3e-4d6f-9a55-2f1f0c7c1a10';
  const OTHER = '5d2f7f0e-1111-4222-8333-944455556666';
  const at = (path: string) => `/api/bff/skynotify${path}`;

  let restore: () => void;
  beforeEach(() => {
    restore = saveEnv('SKYNOTIFY_API_URL');
    process.env.SKYNOTIFY_API_URL = API;
  });
  afterEach(() => restore());

  it.each([
    ['GET', '/v1/me/access'],
    ['GET', '/v1/me/team_audiences'],
    ['GET', '/v1/mail_tasks'],
    ['POST', '/v1/mail_tasks'],
    ['GET', '/v1/mail_tasks.csv'],
    ['POST', '/v1/mail_tasks/single'],
    ['POST', '/v1/mail_tasks/form-source'],
    ['POST', '/v1/mail_tasks/skip-count'],
    ['POST', '/v1/mail_tasks/test'],
    ['POST', '/v1/mail_tasks/scheduled/list'],
    ['POST', '/v1/mail_tasks/scheduled/single'],
    ['GET', '/v1/mail_tasks/summary'],
    ['GET', '/v1/mail_tasks/report'],
    ['GET', '/v1/mail_tasks/tracking-mode'],
    ['GET', `/v1/mail_tasks/${ID}`],
    ['GET', `/v1/mail_tasks/${ID}/events`],
    ['GET', `/v1/mail_tasks/${ID}/content-views`],
    ['GET', `/v1/mail_tasks/${ID}/tracking`],
    ['GET', `/v1/mail_tasks/${ID}/tracking/recipients`],
    ['GET', `/v1/mail_tasks/${ID}/recipients.csv`],
    ['GET', `/v1/mail_tasks/${ID}/queue`],
    ['GET', `/v1/mail_tasks/${ID}/queue/${OTHER}`],
    ['GET', `/v1/mail_tasks/${ID}/queue/${OTHER}/content`],
    ['POST', `/v1/mail_tasks/${ID}/pause`],
    ['POST', `/v1/mail_tasks/${ID}/resume`],
    ['POST', `/v1/mail_tasks/${ID}/cancel`],
    ['POST', `/v1/mail_tasks/${ID}/retry-failed`],
    ['PATCH', `/v1/mail_tasks/${ID}/schedule`],
    ['GET', `/v1/mail_queue/${ID}`],
    ['GET', '/v1/mail_task_drafts'],
    ['GET', `/v1/mail_task_drafts/${ID}`],
    ['PUT', `/v1/mail_task_drafts/${ID}`],
    ['DELETE', `/v1/mail_task_drafts/${ID}`],
    ['POST', `/v1/mail_task_drafts/${ID}/send`],
    ['GET', '/v1/recipients/history'],
    ['GET', '/v1/csv_downloads'],
    ['GET', '/v1/mail_test_sends'],
    ['GET', `/v1/form_mail_sources/${ID}`],
    ['GET', '/v1/news_sends/availability'],
    ['POST', '/v1/news_sends'],
    ['POST', '/v1/news_sends/preview'],
    ['POST', '/v1/news_sends/count'],
    ['POST', '/v1/news_sends/test'],
    ['POST', '/v1/news_sends/scheduled'],
    ['POST', `/v1/news_sends/${ID}/resend-missing`],
    ['GET', '/v1/mail_approvals'],
    ['POST', '/v1/mail_approvals'],
    ['GET', `/v1/mail_approvals/${ID}`],
    ['POST', `/v1/mail_approvals/${ID}/approve`],
    ['POST', `/v1/mail_approvals/${ID}/return`],
    ['POST', `/v1/mail_approvals/${ID}/reject`],
    ['POST', `/v1/mail_approvals/${ID}/accept`],
    ['POST', `/v1/mail_approvals/${ID}/decline`],
    ['POST', `/v1/mail_approvals/${ID}/resubmit`],
    ['POST', `/v1/mail_approvals/${ID}/withdraw`],
    ['POST', `/v1/mail_approvals/${ID}/cancel`],
    ['PATCH', `/v1/mail_approvals/${ID}/schedule`],
    ['GET', '/v1/templates'],
    ['POST', '/v1/templates'],
    ['GET', `/v1/templates/${ID}`],
    ['DELETE', `/v1/templates/${ID}`],
    ['GET', '/v1/templates/by-key/free.basic'],
    ['POST', `/v1/templates/${ID}/restore`],
    ['POST', `/v1/templates/${ID}/drafts`],
    ['POST', `/v1/templates/${ID}/required-variables`],
    ['DELETE', `/v1/templates/${ID}/required-variables/Event_Name1`],
    ['PUT', `/v1/templates/${ID}/variable-labels/Event_Name1`],
    ['DELETE', `/v1/templates/${ID}/variable-labels/Event_Name1`],
    ['PUT', `/v1/templates/${ID}/content-sensitive`],
    ['GET', `/v1/templates/${ID}/content-sensitive/events`],
    ['GET', `/v1/templates/${ID}/versions`],
    ['GET', `/v1/templates/${ID}/versions/${OTHER}`],
    ['POST', `/v1/templates/${ID}/versions/${OTHER}/publish`],
    ['POST', `/v1/templates/${ID}/versions/${OTHER}/restore`],
    ['POST', `/v1/templates/${ID}/versions/${OTHER}/discard`],
    ['GET', '/v1/notification_types'],
    ['GET', '/v1/notification_types/event.reminder-day'],
    ['PATCH', '/v1/notification_types/event.reminder-day'],
    ['GET', '/v1/notification_types/event.reminder-day/revisions'],
    ['POST', '/v1/notification_types/event.reminder-day/revisions/12/restore'],
    ['POST', '/v1/notification_types/event.reminder-day/inbox/preview'],
    ['GET', '/v1/mailing_lists'],
    ['POST', '/v1/mailing_lists'],
    ['GET', `/v1/mailing_lists/${ID}`],
    ['PATCH', `/v1/mailing_lists/${ID}`],
    ['DELETE', `/v1/mailing_lists/${ID}`],
    ['POST', `/v1/mailing_lists/${ID}/restore`],
    ['GET', `/v1/mailing_lists/${ID}/recipients`],
    ['POST', `/v1/mailing_lists/${ID}/recipients`],
    ['DELETE', `/v1/mailing_lists/${ID}/recipients/${OTHER}`],
    ['GET', '/v1/suppressions'],
    ['GET', '/v1/suppressions.csv'],
    ['GET', '/v1/suppressions/bounces'],
    ['GET', '/v1/suppressions/soft-bounces'],
    ['GET', '/v1/suppressions/reactivations'],
    ['DELETE', `/v1/suppressions/${ID}`],
    ['POST', `/v1/suppressions/${ID}/reactivate`],
  ])('passes %s %s on: a screen calls it', (method, path) => {
    expect(upstreamFor(method, at(path), '', CORE)).toEqual({
      api: 'skynotify',
      url: `${API}${path}`,
    });
  });

  it('passes the query on as the page wrote it', () => {
    expect(upstreamFor('GET', at('/v1/mail_tasks'), '?_start=0&_end=20&q=a%20b%26c', CORE)).toEqual(
      {
        api: 'skynotify',
        url: `${API}/v1/mail_tasks?_start=0&_end=20&q=a%20b%26c`,
      },
    );
  });

  it.each([
    [
      '/v1/mail_tasks/report',
      `?kind=bulk&template_id=${ID}&from=2026-11-01&to=2026-11-30&_sort=open_rate&_order=asc&_start=0&_end=25`,
    ],
    ['/v1/mail_tasks.csv', `?kind=bulk&template_id=${ID}&from=2026-11-01&to=2026-11-30`],
  ])('passes the filters of the reports page on to %s', (path, search) => {
    expect(upstreamFor('GET', at(path), search, CORE)).toEqual({
      api: 'skynotify',
      url: `${API}${path}${search}`,
    });
  });

  it.each([
    // Open to every person SkyNotify accepts a token from, and no screen of the module's
    ['GET', '/v1/me/inbox'],
    ['POST', '/v1/me/inbox/read-all'],
    ['GET', '/v1/me/devices'],
    ['PUT', `/v1/me/devices/${ID}`],
    ['GET', '/v1/me/email-delivery'],
    ['GET', '/v1/me'],
    // Services' own
    ['POST', '/v1/notifications'],
    ['PUT', `/v1/account-erasures/${ID}`],
    ['PUT', `/v1/tracking-withdrawals/${ID}`],
    ['POST', '/v1/form_mail_sources'],
    ['GET', '/v1/metrics'],
    // Beside the API
    ['GET', '/health'],
    ['GET', '/docs/openapi.json'],
    ['GET', '/v2/mail_tasks'],
    ['GET', '/u/token'],
    // Another spelling, or an id that is none
    ['GET', '/v1/mail_tasks/'],
    ['GET', '/v1/Mail_Tasks'],
    ['GET', '/v1/%6Dail_tasks'],
    ['GET', '/v1/mail_tasks/1'],
    ['GET', '/v1/mail_tasksxcsv'],
    ['GET', '/v1/mail_tasks.json'],
    ['GET', '/v1/mail_tasks/report.csv'],
    ['GET', `/v1/mail_tasks/report/${ID}`],
    ['GET', `/v1/mail_tasks/${ID}/report`],
    ['GET', '/v1/mail_tasks/1/recipients.csv'],
    ['POST', '/v1/mail_tasks/scheduled'],
    ['PATCH', '/v1/mail_tasks/1/schedule'],
    ['POST', '/v1/news_sends/1/resend-missing'],
    ['POST', `/v1/news_sends/${ID}/scheduled`],
    ['POST', '/v1/mail_approvals/1/withdraw'],
    ['POST', '/v1/mail_approvals/1/cancel'],
    ['PATCH', '/v1/mail_approvals/1/schedule'],
    ['POST', '/v1/mail_approvals/cancel'],
    ['POST', `/v1/mail_approvals/${ID}/cancel/x`],
    ['GET', `/v1/mail_test_sends/${ID}`],
    ['GET', '/v1/mail_task_drafts/1'],
    ['GET', `/v1/mail_task_drafts/${ID}/recipients`],
    ['GET', '/v1/templates.csv'],
    ['POST', '/v1/notification_types/event.reminder-day/revisions/0/restore'],
    ['GET', '/v1/notification_types/event.reminder-day/revisions/1'],
    ['GET', `/v1/mail_tasks/${ID};x`],
    ['GET', `/v1/mail_tasks/${ID}/queue/${OTHER}/content/x`],
    ['GET', '/v1/templates/by-key/Free Basic'.replace(' ', '%20')],
    // Encoded twice: whole once decoded, so only the known shapes stop it
    ['GET', '/v1/mail_tasks/%252e%252e'],
    ['GET', '/v1/mail_tasks/%252e%252e%252fmetrics'],
    ['GET', `/v1/mail_tasks/${ID}%252fqueue`],
    ['GET', '/v1/templates/by-key/a%255cb'],
    ['GET', '/v1/%252e%252e/metrics'],
  ])('refuses %s %s: no screen calls it (404)', (method, path) => {
    expect(upstreamFor(method, at(path), '', CORE)).toEqual({ refused: 404 });
  });

  it.each([
    '/v1/mail_tasks/../metrics',
    '/v1/./mail_tasks',
    '/v1/mail_tasks/%2e%2e/metrics',
    '/v1/mail_tasks/%2E%2E%2Fmetrics',
    '/v1/mail_tasks%2f..%2fmetrics',
    '/v1/mail_tasks/%5c..%5cmetrics',
    '/v1\\mail_tasks',
    '//evil.test/v1/mail_tasks',
    '//v1/mail_tasks',
    '/v1//mail_tasks',
    '/v1/mail_tasks%00',
    '/v1/mail_tasks/%',
  ])('refuses %s: a path the page never sends (400)', (path) => {
    expect(upstreamFor('GET', at(path), '', CORE)).toEqual({ refused: 400 });
  });

  it.each([
    ['DELETE', '/v1/mail_tasks', ['GET', 'HEAD', 'POST']],
    ['PATCH', `/v1/templates/${ID}`, ['GET', 'HEAD', 'DELETE']],
    ['PUT', '/v1/templates/by-key/free.basic', ['GET', 'HEAD']],
    ['PUT', '/v1/notification_types/event.reminder-day', ['GET', 'HEAD', 'PATCH']],
    ['POST', '/v1/mail_tasks.csv', ['GET', 'HEAD']],
    ['GET', `/v1/mail_tasks/${ID}/cancel`, ['POST']],
    ['GET', '/v1/mail_tasks/scheduled/list', ['POST']],
    ['GET', '/v1/mail_tasks/test', ['POST']],
    ['POST', '/v1/mail_tasks/report', ['GET', 'HEAD']],
    ['POST', `/v1/mail_tasks/${ID}/schedule`, ['PATCH']],
    ['POST', '/v1/csv_downloads', ['GET', 'HEAD']],
    ['POST', '/v1/mail_test_sends', ['GET', 'HEAD']],
    ['POST', '/v1/mail_task_drafts', ['GET', 'HEAD']],
    ['PATCH', `/v1/mail_task_drafts/${ID}`, ['GET', 'HEAD', 'PUT', 'DELETE']],
    ['GET', `/v1/mail_task_drafts/${ID}/send`, ['POST']],
    ['GET', `/v1/news_sends/${ID}/resend-missing`, ['POST']],
    ['GET', '/v1/news_sends/scheduled', ['POST']],
    ['GET', `/v1/mail_approvals/${ID}/withdraw`, ['POST']],
    ['DELETE', `/v1/mail_approvals/${ID}/cancel`, ['POST']],
    ['POST', `/v1/mail_approvals/${ID}/schedule`, ['PATCH']],
    ['GET', `/v1/mail_approvals/${ID}/schedule`, ['PATCH']],
    ['POST', '/v1/me/access', ['GET', 'HEAD']],
  ])('refuses %s %s: the path takes other methods', (method, path, allow) => {
    expect(upstreamFor(method, at(path), '', CORE)).toEqual({ refused: 405, allow });
  });

  it.each([
    ['a line break', '?q=a%0d%0aX-Evil:%201'],
    ['a NUL', '?q=%00'],
    ['broken percent-encoding', '?q=%zz'],
    ['a raw space', '?q=a b'],
    ['a fragment', '?q=a#/v1/metrics'],
    ['a backslash', '?q=a\\b'],
    ['too long a query', `?q=${'a'.repeat(5000)}`],
  ])('refuses a query with %s', (_, search) => {
    expect(upstreamFor('GET', at('/v1/mail_tasks'), search, CORE)).toEqual({ refused: 400 });
  });

  it('finds SkyNotify under core’s host when the server names no address', () => {
    delete process.env.SKYNOTIFY_API_URL;
    expect(upstreamFor('GET', at('/v1/me/access'), '', CORE)).toEqual({
      api: 'skynotify',
      url: `${CORE}/api/skynotify/v1/me/access`,
    });
  });

  it.each([
    ['no address', 'notify'],
    ['a host without a scheme', 'skynotify-backend:8080'],
    ['another scheme', 'ftp://notify.test'],
    ['credentials', 'https://u:gizli@notify.test'],
    ['a query', 'https://notify.test?x=1'],
  ])('cannot reach SkyNotify when its setting holds %s (503)', (_, value) => {
    process.env.SKYNOTIFY_API_URL = value;
    expect(upstreamFor('GET', at('/v1/me/access'), '', CORE)).toEqual({
      refused: 503,
      broken: 'SKYNOTIFY_API_URL',
    });
    // core does not depend on it
    expect(upstreamFor('GET', '/api/bff/core/v1/events', '', CORE)).toMatchObject({ api: 'core' });
  });

  it('knows no other product', () => {
    for (const name of ['notify', 'skynotify2', 'SKYNOTIFY', 'skycms']) {
      expect(upstreamFor('GET', `/api/bff/${name}/v1/me/access`, '', CORE)).toEqual({
        refused: 404,
      });
    }
  });
});

describe('safePath', () => {
  it.each(['/v1/events', '/v1/events/e1/', '/v1/urls/a%20b', "/v1/x/a!$&'()*+,;=:@~"])(
    'accepts %s',
    (path) => {
      expect(safePath(path)).toBe(true);
    },
  );

  it.each([
    ['a dot segment', '/v1/events/../metrics'],
    ['a single dot segment', '/v1/./events'],
    ['an encoded slash', '/v1/events/a%2F..%2Fmetrics'],
    ['an encoded slash, lower case', '/v1/events/a%2f'],
    ['an encoded backslash', '/v1/events/a%5C'],
    ['an encoded dot', '/v1/events/%2E%2E'],
    ['an encoded NUL', '/v1/events/a%00'],
    ['a backslash', '/v1/events\\..\\metrics'],
    ['an empty segment', '/v1//events'],
    ['broken percent-encoding', '/v1/events/%zz'],
    ['a lone percent sign', '/v1/events/100%'],
    ['invalid UTF-8', '/v1/events/%C3'],
    ['a space', '/v1/events/a b'],
    ['a question mark', '/v1/events?x'],
    ['no leading slash', 'v1/events'],
  ])('refuses %s', (_, path) => {
    expect(safePath(path)).toBe(false);
  });

  it('makes upstreamFor answer 400 for such a path', () => {
    expect(upstreamFor('GET', '/api/bff/core/v1/events/a%2F..%2Fmetrics', '', CORE)).toEqual({
      refused: 400,
    });
  });
});
