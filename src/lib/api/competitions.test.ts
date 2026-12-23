import { coreFetch, ProblemError } from '@/lib/api/core';
import { competitionsApi } from '@/lib/api/competitions';

jest.mock('@/lib/api/core', () => ({
  ...jest.requireActual('@/lib/api/core'),
  coreFetch: jest.fn(),
}));

describe('competitionsApi', () => {
  it.each([
    [405, true],
    [404, false],
    [503, false],
  ])('knows from %s whether core copies competitions', async (status, copies) => {
    (coreFetch as jest.Mock).mockRejectedValueOnce(new ProblemError(status, 'x'));
    expect(await competitionsApi.takesCopies('e1')).toBe(copies);
    expect(coreFetch).toHaveBeenLastCalledWith('/v1/events/e1/competitions/copy');
  });

  it('reads the corrections past the read cache: another manager may have written one', () => {
    void competitionsApi.adjustments('c1');
    expect(coreFetch).toHaveBeenCalledWith('/v1/competitions/c1/adjustments', {
      cache: 'no-store',
    });
  });
});
