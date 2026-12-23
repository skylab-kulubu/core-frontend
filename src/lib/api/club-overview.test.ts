import { clubOverviewApi, teamStatusApi } from './club-overview';
import { coreFetch, coreFetchResponse } from './core';

jest.mock('./core', () => ({ coreFetch: jest.fn(), coreFetchResponse: jest.fn() }));
jest.mock('./exports', () => ({ ...jest.requireActual('./exports'), saveBlob: jest.fn() }));

beforeEach(() => jest.clearAllMocks());

it('sends only the filters that are set', () => {
  void clubOverviewApi.get();
  expect(coreFetch).toHaveBeenLastCalledWith('/v1/club/workspaces', { cache: 'no-store' });
  void clubOverviewApi.get({ season: 's1', weeks: 8, area: 'arge' });
  expect(coreFetch).toHaveBeenLastCalledWith('/v1/club/workspaces?season=s1&weeks=8&area=arge', {
    cache: 'no-store',
  });
});

it('names the file as core did', async () => {
  (coreFetchResponse as jest.Mock).mockResolvedValue({
    headers: { get: () => 'attachment; filename="kulup-ekipler-2026-12-02.csv"' },
    blob: () => Promise.resolve(new Blob()),
  });
  await expect(clubOverviewApi.download({ weeks: 12 })).resolves.toBe(
    'kulup-ekipler-2026-12-02.csv',
  );
  expect(coreFetchResponse).toHaveBeenCalledWith('/v1/club/workspaces.csv?weeks=12');
});

it('writes a Team’s status', () => {
  void teamStatusApi.write('t 1', { status: 'at_risk', note: 'x' });
  expect(coreFetch).toHaveBeenLastCalledWith('/v1/workspaces/t%201/status-updates', {
    method: 'POST',
    body: '{"status":"at_risk","note":"x"}',
  });
});
