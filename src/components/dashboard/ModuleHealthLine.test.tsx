import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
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

const last = { at: '2026-12-25T08:00:00Z', version: 'sha-1b2c3d4', stage: 'app', error: 'script' };
const line = () => screen.findByRole('region', { name: 'Modüller' });

beforeEach(() => {
  jest.useFakeTimers({
    now: new Date('2026-12-25T12:00:00Z'),
    doNotFake: ['setTimeout', 'setInterval', 'clearInterval', 'queueMicrotask', 'nextTick'],
  });
});
afterEach(() => jest.useRealTimers());

it.each([
  [{ loads: 21, failedLoads: 1 }, "Notify modülü 21 yüklemenin 1'inde açılmadı."],
  [{ loads: 21, failedLoads: 3, errors: 2 }, "Notify modülü 21 yüklemenin 3'ünde açılmadı."],
  [{ loads: 21, failedLoads: 6 }, "Notify modülü 21 yüklemenin 6'sında açılmadı."],
  [{ errors: 2 }, 'Notify modülü çalışırken 2 kez hata verdi.'],
])('says in one sentence what went wrong: %j', async (change, sentence) => {
  answer([{ ...row, ...change, last }]);
  render(<ModuleHealthLine userId="u1" />);
  const summary = (await line()).querySelector('summary')!;
  const hour = new Date(last.at).toLocaleTimeString('tr-TR', {
    hour: '2-digit',
    minute: '2-digit',
  });
  expect(summary).toHaveTextContent(`${sentence} Son hata ${hour}.`);
  expect(summary).not.toHaveTextContent(/%|sha-|genelde/);
});

it('names the day of an error that was not today', async () => {
  answer([{ ...row, errors: 1, last: { ...last, at: '2026-12-24T12:00:00Z' } }]);
  render(<ModuleHealthLine userId="u1" />);
  expect(await line()).toHaveTextContent(/Son hata 24 Aralık \d\d:\d\d\./);
});

it('opens to the numbers', async () => {
  answer([{ ...row, failedLoads: 2, errors: 1, last }]);
  render(<ModuleHealthLine userId="u1" />);
  const details = (await line()).querySelector('details')!;
  expect(details.open).toBe(false);
  await userEvent.click(details.querySelector('summary')!);
  expect(details.open).toBe(true);
  expect(screen.getByText('40, 2 başarısız')).toBeVisible();
  expect(screen.getByText('genelde 0,4 sn')).toBeVisible();
  expect(screen.getByText('dosya yüklenemedi, sayfa yüklenirken')).toBeVisible();
  expect(screen.getByText('sha-1b2c3d4')).toBeVisible();
});

it('reads a refusal’s body too, so that the request ends', async () => {
  const json = jest.fn(async () => ({ status: 503 }));
  (bffFetch as jest.Mock).mockResolvedValue({ ok: false, json });
  render(<ModuleHealthLine userId="u1" />);
  await waitFor(() => expect(json).toHaveBeenCalled());
});

it.each([
  ['no module was opened', () => answer([])],
  ['every module works', () => answer([row])],
  ['it cannot be read', () => answer([{ ...row, errors: 1, last }], false)],
])('is nothing when %s', async (_what, given) => {
  given();
  const { container } = render(<ModuleHealthLine userId="u1" />);
  await waitFor(() => expect(bffFetch).toHaveBeenCalled());
  await Promise.resolve();
  expect(container.querySelector('section')).toBeNull();
});
