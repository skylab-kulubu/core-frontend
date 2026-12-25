/**
 * The calls SkyNotify's screens make, method and path (skynotify-frontend, `src/lib`), and nothing
 * else of its API. The panel holds a token for everyone who signs in, and SkyNotify asks no role for
 * a person's own routes, so whatever stands here is open to all of them. Left out on purpose: the
 * person's inbox, devices and e-mail delivery (the account center's and the app's), and what only
 * services call (`/v1/notifications`, account erasures, tracking withdrawals, form sources being
 * created, a template written by its key, `/v1/metrics`).
 *
 * A new screen that calls something new adds its line here.
 */
export type ApiShape = { methods: readonly string[]; path: RegExp };

/** Every id in SkyNotify's paths is a UUID. */
const ID = '[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}';
/** A template's or notification type's key and a variable's name, as SkyNotify accepts them. */
const KEY = '[a-z0-9][a-z0-9.-]{1,62}[a-z0-9]';
const NAME = '[A-Za-z_][A-Za-z0-9_]{0,63}';
/** A notification type's revisions are numbered from 1. */
const REVISION = '[1-9][0-9]{0,8}';

const shape = (methods: string, path: string): ApiShape => ({
  methods: methods.replace('GET', 'GET HEAD').split(' '),
  path: new RegExp(`^/v1/${path}$`),
});

export const SKYNOTIFY_SHAPES: readonly ApiShape[] = [
  // What the person may do, and the Teams they may write to
  shape('GET', 'me/access'),
  shape('GET', 'me/team_audiences'),

  // Sends
  shape('GET POST', 'mail_tasks'),
  shape('GET', 'mail_tasks\\.csv'),
  shape('POST', 'mail_tasks/(?:single|form-source|skip-count|test)'),
  shape('POST', 'mail_tasks/scheduled/(?:list|single)'),
  shape('GET', 'mail_tasks/(?:summary|report|tracking-mode)'),
  shape('GET', `mail_tasks/${ID}`),
  shape('GET', `mail_tasks/${ID}/(?:events|content-views|tracking|tracking/recipients|queue)`),
  shape('GET', `mail_tasks/${ID}/recipients\\.csv`),
  shape('GET', `mail_tasks/${ID}/queue/${ID}(?:/content)?`),
  shape('POST', `mail_tasks/${ID}/(?:pause|resume|cancel|retry-failed)`),
  shape('PATCH', `mail_tasks/${ID}/schedule`),
  shape('GET', `mail_queue/${ID}`),
  shape('GET', 'mail_task_drafts'),
  shape('GET PUT DELETE', `mail_task_drafts/${ID}`),
  shape('POST', `mail_task_drafts/${ID}/send`),
  shape('GET', 'recipients/history'),
  shape('GET', 'csv_downloads'),
  shape('GET', 'mail_test_sends'),
  shape('GET', `form_mail_sources/${ID}`),
  shape('GET', 'news_sends/availability'),
  shape('POST', 'news_sends(?:/(?:preview|count|test|scheduled))?'),
  shape('POST', `news_sends/${ID}/resend-missing`),

  // Approvals
  shape('GET POST', 'mail_approvals'),
  shape('GET', `mail_approvals/${ID}`),
  shape(
    'POST',
    `mail_approvals/${ID}/(?:approve|return|reject|accept|decline|resubmit|withdraw|cancel)`,
  ),
  shape('PATCH', `mail_approvals/${ID}/schedule`),

  // Templates
  shape('GET POST', 'templates'),
  shape('GET DELETE', `templates/${ID}`),
  shape('GET', `templates/by-key/${KEY}`),
  shape('POST', `templates/${ID}/(?:restore|drafts|required-variables)`),
  shape('DELETE', `templates/${ID}/required-variables/${NAME}`),
  shape('PUT DELETE', `templates/${ID}/variable-labels/${NAME}`),
  shape('PUT', `templates/${ID}/content-sensitive`),
  shape('GET', `templates/${ID}/content-sensitive/events`),
  shape('GET', `templates/${ID}/versions(?:/${ID})?`),
  shape('POST', `templates/${ID}/versions/${ID}/(?:publish|restore|discard)`),

  // Notification types; a service writes its own with PUT, no screen does
  shape('GET', 'notification_types'),
  shape('GET PATCH', `notification_types/${KEY}`),
  shape('GET', `notification_types/${KEY}/revisions`),
  shape('POST', `notification_types/${KEY}/revisions/${REVISION}/restore`),
  shape('POST', `notification_types/${KEY}/inbox/preview`),

  // Lists
  shape('GET POST', 'mailing_lists'),
  shape('GET PATCH DELETE', `mailing_lists/${ID}`),
  shape('POST', `mailing_lists/${ID}/restore`),
  shape('GET POST', `mailing_lists/${ID}/recipients`),
  shape('DELETE', `mailing_lists/${ID}/recipients/${ID}`),

  // Addresses mail no longer goes to
  shape('GET', 'suppressions(?:/(?:bounces|soft-bounces|reactivations))?'),
  shape('GET', 'suppressions\\.csv'),
  shape('DELETE', `suppressions/${ID}`),
  shape('POST', `suppressions/${ID}/reactivate`),
];
