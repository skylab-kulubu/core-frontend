import { publicTableHref } from './competition-table';

describe('publicTableHref', () => {
  it('is the page of the image’s site, production’s without one', () => {
    expect(publicTableHref('agc-1', 'https://sandbox.yildizskylab.com/')).toBe(
      'https://sandbox.yildizskylab.com/yarisma/agc-1',
    );
    for (const env of [undefined, '', ' '])
      expect(publicTableHref('agc-1', env)).toBe('https://yildizskylab.com/yarisma/agc-1');
  });
});
