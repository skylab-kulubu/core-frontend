/**
 * Opens a tab for an address that is read first. Called from the click itself: the tab opens at
 * once, for one asked for after the read is a pop-up to the browser. Answers the address when no
 * tab shows it (blocked, or closed meanwhile), for `notify.unopenedTab`; else null.
 */
export async function openInTab(read: () => Promise<string>): Promise<string | null> {
  const tab = window.open('', '_blank');
  try {
    const href = await read();
    if (!tab || tab.closed) return href;
    tab.opener = null;
    tab.location.href = href;
    return null;
  } catch (cause) {
    tab?.close();
    throw cause;
  }
}
