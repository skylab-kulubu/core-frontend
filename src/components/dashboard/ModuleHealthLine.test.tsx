import { render, screen, waitFor } from '@testing-library/react';
import { bffFetch } from '@/lib/api/core';
import { ModuleHealthLine } from './ModuleHealthLine';

jest.mock('@/lib/api/core', () => ({ bffFetch: jest.fn() }));
jest.mock('@/lib/use-shell-apps', () => ({
  useShellApps: () => [{ id: 'notify', name: 'Notify', url: 'https://notify.example.com' }],
}));

const answer = (modules: unknown[], ok = true) =>
  (bffFetch as jest.Mock).mockResolvedValue({
    ok,
    json: async () => ({ since: '2026-12-24T09:00:00Z', modules }),
  });
const row = { module: 'notify', loads: 40, failedLoads: 0, errors: 0, medianMs: 420, last: null };

it('says how the module loaded', async () => {
  answer([row]);
  render(<ModuleHealthLine userId="u1" />);
  const line = await screen.findByRole('region', { name: 'Modüller' });
  expect(line).toHaveTextContent('Notify modülü');
  expect(line).toHaveTextContent('40 yükleme · ortanca 0,4 sn');
  expect(line).not.toHaveTextContent('Son hata');
});

it('names the last error with its build and step', async () => {
  const last = {
    at: '2026-12-25T08:00:00Z',
    version: 'sha-1b2c3d4',
    stage: 'app',
    error: 'script',
  };
  answer([{ ...row, failedLoads: 2, errors: 1, last }]);
  render(<ModuleHealthLine userId="u1" />);
  const line = await screen.findByRole('region', { name: 'Modüller' });
  expect(line).toHaveTextContent('2 başarısız (%5) · 1 hata');
  expect(line).toHaveTextContent('sayfa yüklenirken, dosya yüklenemedi (sha-1b2c3d4)');
});

it.each([
  ['no module was opened', () => answer([])],
  ['it cannot be read', () => answer([row], false)],
])('is nothing when %s', async (_what, given) => {
  given();
  const { container } = render(<ModuleHealthLine userId="u1" />);
  await waitFor(() => expect(bffFetch).toHaveBeenCalled());
  await Promise.resolve();
  expect(container.querySelector('section')).toBeNull();
});
