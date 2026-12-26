/**
 * The keyboard and the reader go on from the top of `part`, however far down the last one was. A
 * drawer whose focused control goes away takes the keyboard to itself in the next frame: it is
 * brought back then.
 */
export function startAt(part: HTMLElement | null) {
  if (!part) return;
  part.scrollIntoView?.({ block: 'start' });
  part.focus({ preventScroll: true });
  requestAnimationFrame(() => {
    const has = document.activeElement;
    if (part.isConnected && has !== part && has?.contains(part))
      part.focus({ preventScroll: true });
  });
}
