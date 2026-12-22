'use client';

import { useEffect, useMemo, type ComponentPropsWithRef, type MouseEvent } from 'react';
import { usePanelContext } from './context.js';

export type LinkProps = Omit<ComponentPropsWithRef<'a'>, 'href'> & {
  /** One of the module's pages, from its root: `/sends/42`. */
  to: string;
};

/** Whether the browser should follow the link itself: a new tab, a download, a menu. */
function leftToBrowser(event: MouseEvent<HTMLAnchorElement>): boolean {
  const { target } = event.currentTarget;
  return (
    event.defaultPrevented ||
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey ||
    (target !== '' && target !== '_self') ||
    event.currentTarget.hasAttribute('download')
  );
}

/**
 * A link to one of the module's pages, opened by the panel's router without a page load. A link to
 * any other address is drawn without one and reported, so one bad record does not take the page down.
 */
export function Link({ to, onClick, ...props }: LinkProps) {
  const ctx = usePanelContext();
  const { href, refused } = useMemo((): { href?: string; refused?: unknown } => {
    try {
      return { href: ctx.href(to) };
    } catch (error) {
      return { refused: error };
    }
  }, [ctx, to]);

  useEffect(() => {
    if (refused) ctx.reportError(refused, { link: String(to) });
  }, [ctx, refused, to]);

  return (
    <a
      {...props}
      href={href}
      onClick={(event) => {
        onClick?.(event);
        if (!href || leftToBrowser(event)) return;
        event.preventDefault();
        ctx.navigate(to);
      }}
    />
  );
}
