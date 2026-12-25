import { openInTab } from '@/lib/open-tab';

export const DEFAULT_MAIL_ORIGIN = 'https://notify.yildizskylab.com';

export function mailOrigin(env = process.env.NEXT_PUBLIC_MAIL_URL): string {
  return (env ?? '').trim().replace(/\/+$/, '') || DEFAULT_MAIL_ORIGIN;
}

export function eventMailComposeHref(mailListId: string, origin = mailOrigin()): string {
  const url = new URL(`${origin.replace(/\/+$/, '')}/mail-tasks/create`);
  url.searchParams.set('mail_list_id', mailListId);
  return url.toString();
}

export function eventMailListHref(mailListId: string, origin = mailOrigin()): string {
  return `${origin.replace(/\/+$/, '')}/mailing-lists/show/${encodeURIComponent(mailListId)}`;
}

export type EventMailSync = (eventId: string) => Promise<{ mailListId: string }>;

/**
 * Makes the Event's mailing list and opens SkyNotify's compose page for it, from the click itself.
 * Answers the page's address when no tab shows it (openInTab), else null.
 */
export function openEventMail(eventId: string, sync: EventMailSync): Promise<string | null> {
  return openInTab(async () => eventMailComposeHref((await sync(eventId)).mailListId));
}
