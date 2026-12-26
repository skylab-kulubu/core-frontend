import type { SyntheticEvent } from 'react';

const still = (event: SyntheticEvent) => {
  event.preventDefault();
  event.stopPropagation();
};
const CLOSING = { onClickCapture: still, onSubmitCapture: still };

/**
 * For the content of a dialog or drawer: once it closes, no press in it does anything. It is on
 * screen while it moves out, and a second press on its button would send the request again.
 */
export const whileOpen = (open: boolean) => (open ? undefined : CLOSING);
