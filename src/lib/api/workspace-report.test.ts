import { coreFetch, coreFetchResponse } from './core';
import { workspaceReportApi } from './workspace-report';

jest.mock('./core', () => ({ coreFetch: jest.fn(), coreFetchResponse: jest.fn() }));
jest.mock('./exports', () => ({
  ...jest.requireActual('./exports'),
  saveBlob: jest.fn(),
}));

beforeEach(() => jest.clearAllMocks());

it('sends only the filters that are set', () => {
  void workspaceReportApi.report('t1');
  expect(coreFetch).toHaveBeenLastCalledWith('/v1/workspaces/t1/report', { cache: 'no-store' });
  void workspaceReportApi.report('t1', { season: 's1', scope: 'cv' });
  expect(coreFetch).toHaveBeenLastCalledWith('/v1/workspaces/t1/report?season=s1&scope=cv', {
    cache: 'no-store',
  });
  void workspaceReportApi.progress('t1', 'u1', { season: 's1' });
  expect(coreFetch).toHaveBeenLastCalledWith('/v1/workspaces/t1/members/u1/progress?season=s1', {
    cache: 'no-store',
  });
});

it('names the file as core did', async () => {
  (coreFetchResponse as jest.Mock).mockResolvedValue({
    headers: { get: () => 'attachment; filename="airlab-yoklama.csv"' },
    blob: () => Promise.resolve(new Blob()),
  });
  await expect(
    workspaceReportApi.download('t1', 'attendance', 'csv', { season: 's1' }),
  ).resolves.toBe('airlab-yoklama.csv');
  expect(coreFetchResponse).toHaveBeenCalledWith(
    '/v1/workspaces/t1/exports/attendance.csv?season=s1',
  );
});
