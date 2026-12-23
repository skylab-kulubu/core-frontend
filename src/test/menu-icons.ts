import { within } from '@testing-library/react';

/** The items of an object page's menu drawn without an icon (the icon says nothing to a screen reader). */
export function itemsWithoutIcon(menu: HTMLElement): (string | null)[] {
  return within(menu)
    .getAllByRole('link')
    .filter((link) => !link.querySelector('svg[aria-hidden="true"]'))
    .map((link) => link.textContent);
}
