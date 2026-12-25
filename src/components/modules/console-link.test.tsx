import { AppShell } from '@skylab-kulubu/skylcn-ui';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AdminSidebar } from '@/components/layout/AdminSidebar';
import { ModuleHostContext, type ModuleHost } from '@/lib/modules/host';
import { forgetShellApps } from '@/lib/use-shell-apps';
import type { UserDto } from '@/types/api';
import { ModulePlace } from './ModulePlace';

/** A product is in the menu as its module or in the brand's switcher as its own site, not both. */

const get = jest.fn();
jest.mock('@/lib/api/shell', () => ({ shellApi: { get: () => get() } }));
let pathname = '/notify';
jest.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NOT_FOUND');
  },
  usePathname: () => pathname,
  useSearchParams: () => new URLSearchParams(),
}));
const loadRemote = jest.fn();
jest.mock('@module-federation/runtime', () => ({
  createInstance: () => ({
    initializeSharing: () => [],
    registerRemotes: () => undefined,
    loadRemote: (name: string) => loadRemote(name),
  }),
}));

const user: UserDto = {
  id: 'u1',
  username: 'yasemin',
  email: 'yasemin@example.com',
  firstName: 'Yasemin',
  lastName: 'Kurul',
  roles: [],
  groups: ['/UYELER/YK'],
};
const host: ModuleHost = {
  user: { id: user.id, name: 'Yasemin Kurul' },
  navigate: jest.fn(),
  setTitle: jest.fn(),
  open: () => () => undefined,
  products: {},
};
const MAIL = { id: 'mail', name: 'Mail', url: 'https://mail.example.com' };
const SITE = 'https://notify.example.com';

/** Core's Notify row; another app each time, since a page keeps what it has loaded. */
let made = 0;
function notify(change: Record<string, unknown> = {}) {
  const id = `notify${(made += 1)}`;
  const entry = `/_mf/${id}/sha-1b2c3d4/remoteEntry.js`;
  const integrity = `sha384-${'A'.repeat(64)}`;
  const pinned = { prefix: '/notify', contract: 1, version: 'sha-1b2c3d4', entry, integrity };
  return { id, name: 'Notify', url: SITE, module: { ...pinned, ...change } };
}

const menu = {
  section: { id: 'notify', label: 'Notify' },
  links: async () => [{ path: '/sends', label: 'Gönderimler' }],
};
let broken = false;
const App = () => {
  if (broken) throw new Error('broken while drawing');
  return <h1>Notify özeti</h1>;
};

function open(row: object, { page = false } = {}) {
  get.mockResolvedValue({ apps: [row, MAIL] });
  const draw = (withPage: boolean) => (
    <ModuleHostContext.Provider value={host}>
      <AppShell storageKey={null} sidebar={<AdminSidebar user={user} navigationContext={{}} />}>
        {withPage ? <ModulePlace prefix="/notify" /> : <p>İçerik</p>}
      </AppShell>
    </ModuleHostContext.Provider>
  );
  const { rerender } = render(draw(page));
  return { leave: () => rerender(draw(false)) };
}

const failedMenu = () =>
  screen.findByRole('button', { name: 'Notify: Yüklenemedi · Yeniden dene' });
const moduleLink = () => screen.findByRole('link', { name: 'Gönderimler' });

/** The switcher's names and Notify's address in it, read with the menu opened and closed again. */
async function switcher() {
  const pointer = userEvent.setup();
  await pointer.click(screen.getByRole('button', { name: 'Kulüp konsolları' }));
  const list = await screen.findByRole('menu');
  const rows = within(list).getAllByRole('menuitem');
  const site = within(list)
    .queryByRole('menuitem', { name: /Notify/ })
    ?.getAttribute('href');
  const names = rows.map((row) => /Yönetim|Notify|Mail/.exec(row.textContent ?? '')?.[0]);
  await pointer.keyboard('{Escape}');
  await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument());
  return { names, site };
}
const WITHOUT = { names: ['Yönetim', 'Mail'], site: undefined };
const WITH = { names: ['Yönetim', 'Notify', 'Mail'], site: SITE };

beforeEach(() => {
  pathname = '/notify';
  broken = false;
  get.mockReset();
  loadRemote.mockReset();
  loadRemote.mockImplementation(async (name: string) => ({
    default: name.endsWith('/menu') ? menu : App,
  }));
  window.localStorage.clear();
  forgetShellApps();
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => jest.restoreAllMocks());

it('leaves the site out while the module is in the menu', async () => {
  open(notify());
  await moduleLink();
  expect(await switcher()).toEqual(WITHOUT);
});

it('keeps the site of a product without a module', async () => {
  open({ id: 'notify', name: 'Notify', url: SITE });
  await waitFor(async () => expect(await switcher()).toEqual(WITH));
});

it.each([
  ['refused by its address', { entry: 'https://evil.example/remoteEntry.js' }],
  ['refused without a digest', { integrity: undefined }],
  ['written for a contract the panel does not carry', { contract: 2 }],
])('keeps the site of a module %s', async (_, change) => {
  open(notify(change));
  await failedMenu();
  expect(await switcher()).toEqual(WITH);
  expect(loadRemote).not.toHaveBeenCalled();
});

it('gives the site back when the module does not load, until it does', async () => {
  loadRemote.mockRejectedValueOnce(new Error('network'));
  open(notify());
  const row = await failedMenu();
  expect(await switcher()).toEqual(WITH);

  await userEvent.click(row);
  await moduleLink();
  expect(await switcher()).toEqual(WITHOUT);
});

it('gives the site back when the menu’s links do not come', async () => {
  const links = jest.fn().mockRejectedValue(new Error('503'));
  loadRemote.mockResolvedValue({ default: { ...menu, links } });
  open(notify());
  await failedMenu();
  expect(await switcher()).toEqual(WITH);
});

it('gives the site back on a page that broke, though the menu works', async () => {
  broken = true;
  const { leave } = open(notify(), { page: true });
  expect(await screen.findByRole('alert')).toHaveTextContent('Notify yüklenemedi');
  await moduleLink();
  expect(await switcher()).toEqual(WITH);

  pathname = '/users';
  leave();
  expect(await switcher()).toEqual(WITHOUT);
});
