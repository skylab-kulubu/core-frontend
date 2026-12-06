import { shellApi } from '@/lib/api/shell';
import {
  forgetShellApps,
  readShellApps,
  SHELL_FAILURE_TTL_MS,
  SHELL_TTL_MS,
} from '@/lib/use-shell-apps';

jest.mock('@/lib/api/shell', () => ({ shellApi: { get: jest.fn() } }));

const get = shellApi.get as jest.Mock;
const ANSWER = {
  apps: [{ id: 'admin', name: 'Yönetim', url: 'https://admin.yildizskylab.com' }],
  profilePicture: null,
};

describe('readShellApps', () => {
  beforeEach(() => {
    get.mockReset();
    forgetShellApps();
  });

  it('asks core once a minute per person, and again after', async () => {
    get.mockResolvedValue(ANSWER);
    const at = Date.now();
    await expect(readShellApps('u1', at)).resolves.toEqual(ANSWER.apps);
    await readShellApps('u1', at + SHELL_TTL_MS - 1);
    expect(get).toHaveBeenCalledTimes(1);
    await readShellApps('u2', at + 1);
    expect(get).toHaveBeenCalledTimes(2);
    await readShellApps('u1', at + SHELL_TTL_MS);
    expect(get).toHaveBeenCalledTimes(3);
  });

  it('shares one question among the sidebars drawn at once', async () => {
    get.mockResolvedValue(ANSWER);
    await Promise.all([readShellApps('u1'), readShellApps('u1'), readShellApps('u1')]);
    expect(get).toHaveBeenCalledTimes(1);
  });

  it('answers null when core refuses, fails or answers something else, and asks again soon', async () => {
    get.mockRejectedValueOnce(new Error('HTTP 404'));
    const at = Date.now();
    await expect(readShellApps('u1', at)).resolves.toBeNull();
    await readShellApps('u1', Date.now() + 1);
    expect(get).toHaveBeenCalledTimes(1);
    get.mockResolvedValueOnce({ title: 'bozuk' });
    await expect(readShellApps('u1', Date.now() + SHELL_FAILURE_TTL_MS + 1)).resolves.toBeNull();
    expect(get).toHaveBeenCalledTimes(2);
  });
});
