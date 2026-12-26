import { ListItem as Item } from '@skylab-kulubu/skylcn-ui';
import type { ComponentProps } from 'react';
import { TEXT_SECONDARY } from '@/lib/ui/type-scale';

/**
 * For a row that opens or picks and whose end only says something (a tag): skylcn-ui lays the end
 * over the row's link or button, so a press on the tag would do nothing. Not for an end with a link
 * or button of its own.
 */
export const PRESS_THROUGH_END = '[&>div>div:last-child]:pointer-events-none';

/** skylcn-ui's ListItem, its line under the title at 13px (skylcn-ui writes 10px). */
export function ListItem({ subtitle, ...props }: ComponentProps<typeof Item>) {
  return (
    <Item
      {...props}
      subtitle={
        subtitle ? (
          <span className={`block truncate ${TEXT_SECONDARY}`}>{subtitle}</span>
        ) : undefined
      }
    />
  );
}
