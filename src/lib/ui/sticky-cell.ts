/**
 * A table's first column that stays while the rest scrolls under it, on a card. In the dark theme
 * the card's colour is a veil over the page, so the cell carries the page under the same veil:
 * `bg-card` alone lets the scrolled cells show through the names.
 */
export const STICKY_CELL =
  'bg-background sticky left-0 z-10 bg-[linear-gradient(var(--card),var(--card))]';
