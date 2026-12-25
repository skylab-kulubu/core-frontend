import { knowsAwardLayers } from './certificate-award-layers';
import { coreFetch, ProblemError } from './core';

jest.mock('./core', () => ({ ...jest.requireActual('./core'), coreFetch: jest.fn() }));

it.each([
  ['its own template of them is there', () => Promise.resolve({}), true],
  ['it is there but not for the reader', () => Promise.reject(new ProblemError(403, 'x')), true],
  ['an older core has none', () => Promise.reject(new ProblemError(404, 'x')), false],
  ['nothing is known', () => Promise.reject(new TypeError('Failed to fetch')), false],
])('%s', async (_, answer, known) => {
  (coreFetch as jest.Mock).mockImplementation(answer);
  expect(await knowsAwardLayers()).toBe(known);
  expect(coreFetch).toHaveBeenCalledWith(
    '/v1/certificate-templates/7a1e0b9e-8b79-4f84-a6d2-2cf2bd4e8f02',
  );
});
