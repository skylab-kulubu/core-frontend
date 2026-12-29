import { coreFetch, ProblemError } from './core';
import { flagsApi } from './competition-flags';

jest.mock('./core', () => ({ ...jest.requireActual('./core'), coreFetch: jest.fn() }));
const fetch = coreFetch as jest.MockedFunction<typeof coreFetch>;

describe('the tasks of a Stage', () => {
  it.each([
    [404, undefined],
    [403, 'forbidden'],
  ])('are none where core answers %s %s', async (status, code) => {
    fetch.mockRejectedValueOnce(new ProblemError(status, 'x', { code }));
    await expect(flagsApi.tasks('c1', 'st1')).resolves.toBeNull();
  });

  it('are refused to an organizer who competes', async () => {
    const why = new ProblemError(403, 'x', { code: 'competes_here' });
    fetch.mockRejectedValueOnce(why);
    await expect(flagsApi.tasks('c1', 'st1')).rejects.toBe(why);
  });
});

it('sends a flag in the body alone', async () => {
  fetch.mockResolvedValueOnce({});
  await flagsApi.setFlags('c1', 'st1', 'q/1', [{ type: 'static', flag: 'SKY{a}' }]);
  const [path, init] = fetch.mock.lastCall!;
  expect(path).toBe('/v1/competitions/c1/stages/st1/items/q%2F1/flags');
  expect(init).toEqual({ method: 'PUT', body: '{"flags":[{"type":"static","flag":"SKY{a}"}]}' });
});
