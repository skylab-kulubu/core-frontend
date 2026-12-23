import { coreFetch } from '@/lib/api/core';
import { competitionsApi } from '@/lib/api/competitions';

jest.mock('@/lib/api/core', () => ({ coreFetch: jest.fn() }));

describe('competitionsApi', () => {
  it('reads the corrections past the read cache: another manager may have written one', () => {
    void competitionsApi.adjustments('c1');
    expect(coreFetch).toHaveBeenCalledWith('/v1/competitions/c1/adjustments', {
      cache: 'no-store',
    });
  });
});
