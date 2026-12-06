import { loadSurfaceRegister } from '@/components/news/use-surface-register';
import { newsApi } from '@/lib/api/news';

jest.mock('@/lib/api/news', () => ({
  ...jest.requireActual('@/lib/api/news'),
  newsApi: { surfaces: jest.fn() },
}));

describe("core's surface register", () => {
  it('is read once a visit; a failed or empty read is tried again', async () => {
    const surfaces = newsApi.surfaces as jest.Mock;
    surfaces.mockRejectedValueOnce(new Error('down'));
    expect(await loadSurfaceRegister()).toEqual([]);
    surfaces.mockResolvedValueOnce({ items: [] });
    expect(await loadSurfaceRegister()).toEqual([]);
    surfaces.mockResolvedValue({ items: [{ key: 'skydays', name: 'SkyDays' }] });
    expect(await loadSurfaceRegister()).toEqual([{ key: 'skydays', name: 'SkyDays' }]);
    expect(await loadSurfaceRegister()).toEqual([{ key: 'skydays', name: 'SkyDays' }]);
    expect(surfaces).toHaveBeenCalledTimes(3);
  });
});
