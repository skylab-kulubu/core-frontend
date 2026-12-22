/**
 * A module's stylesheets stay in the page's head after the module is left, where they would go on
 * styling the panel. Each link of its builds is switched off while the module is closed, and on
 * again when it opens: the module's own loader, which counts them as loaded, adds none twice.
 */
export function switchModuleStyles(id: string, on: boolean): void {
  for (const link of document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')) {
    if (!new URL(link.href, document.baseURI).pathname.startsWith(`/_mf/${id}/`)) continue;
    link.media = on ? 'all' : 'not all';
  }
}
