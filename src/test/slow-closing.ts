import { act } from '@testing-library/react';

/**
 * jsdom animates nothing, so a dialog or drawer is gone at once. Here its closing lasts until
 * `finish`, as it lasts some 200 ms in a browser.
 */
export function slowClosing() {
  let end: () => void = () => {};
  const finished = new Promise<void>((resolve) => {
    end = resolve;
  });
  Element.prototype.getAnimations = function getAnimations() {
    return this.hasAttribute('data-ending-style') ? [{ finished } as unknown as Animation] : [];
  };
  return {
    finish: async () => {
      await act(async () => end());
      delete (Element.prototype as Partial<Element>).getAnimations;
    },
  };
}
