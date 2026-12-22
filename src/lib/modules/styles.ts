/**
 * A module's stylesheets stay in the page's head after the module is left, where they would go on
 * styling the panel. Each link of its builds is switched off while the module is closed, and on
 * again when it opens: the module's own loader, which counts them as loaded, adds none twice.
 */
const open = new Set<string>();

function switchLink(link: HTMLLinkElement): void {
  if (link.rel !== 'stylesheet') return;
  const id = /^\/_mf\/([^/]+)\//.exec(new URL(link.href, document.baseURI).pathname)?.[1];
  if (id) link.media = open.has(id) ? 'all' : 'not all';
}

export function switchModuleStyles(id: string, on: boolean): void {
  if (on) open.add(id);
  else open.delete(id);
  document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]').forEach(switchLink);
}

/**
 * Switches a stylesheet as it arrives, too: a module left before it was ready goes on loading, and
 * its styles would come on with nobody to switch them off. The browser fetches a link that is off
 * all the same, so the module's loader does not wait for it in vain.
 */
export function watchModuleStyles(): void {
  new MutationObserver((changes) => {
    for (const { addedNodes } of changes) {
      for (const node of addedNodes) if (node instanceof HTMLLinkElement) switchLink(node);
    }
  }).observe(document.head, { childList: true });
}
