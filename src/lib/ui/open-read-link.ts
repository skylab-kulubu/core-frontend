import type { ReadLink } from '@/lib/api/workspaces';

/** Opens a private file's short-lived address in a new tab. */
export async function openReadLink(read: () => Promise<ReadLink>): Promise<void> {
  // A window opened before the request keeps the browser from taking it for a pop-up
  const view = window.open('', '_blank');
  try {
    const link = await read();
    if (view) {
      view.opener = null;
      view.location.href = link.url;
    } else window.open(link.url, '_blank', 'noopener');
  } catch (cause) {
    view?.close();
    throw cause;
  }
}
