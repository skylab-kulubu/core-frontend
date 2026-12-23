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

  it('previews, publishes and hides on the result addresses', () => {
    void competitionsApi.previewResult('c1');
    expect(coreFetch).toHaveBeenLastCalledWith('/v1/competitions/c1/results/preview', {
      cache: 'no-store',
    });
    void competitionsApi.publishResult('c1', { basedOn: 'ozet', reason: 'Ceza işlendi' });
    expect(coreFetch).toHaveBeenLastCalledWith('/v1/competitions/c1/results', {
      method: 'POST',
      body: '{"basedOn":"ozet","reason":"Ceza işlendi"}',
    });
    void competitionsApi.result('c1', 2);
    expect(coreFetch).toHaveBeenLastCalledWith('/v1/competitions/c1/results/2', {
      cache: 'no-store',
    });
    void competitionsApi.hideName('c1', 'n1', 'İtiraz etti');
    expect(coreFetch).toHaveBeenLastCalledWith('/v1/competitions/c1/results/names/n1/hide', {
      method: 'POST',
      body: '{"reason":"İtiraz etti"}',
    });
  });
});
