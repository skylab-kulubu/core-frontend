import { AppShell } from '@skylab-kulubu/skylcn-ui';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ModuleHostContext, type ModuleHost } from '@/lib/modules/host';
import { shellAppsFrom } from '@/lib/shell-apps';
import {
  forgetShellApps,
  SHELL_FAILURE_TTL_MS,
  SHELL_TTL_MS,
  useShellApps,
} from '@/lib/use-shell-apps';
import { ModuleMenus } from './ModuleMenus';
import { ModulePlace } from './ModulePlace';

/** Where the keyboard is, and what is read out, as a module that failed is tried again. */

const get = jest.fn();
jest.mock('@/lib/api/shell', () => ({ shellApi: { get: () => get() } }));
jest.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NOT_FOUND');
  },
  usePathname: () => '/notify',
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

const host: ModuleHost = {
  user: { id: 'u1', name: 'Yasemin Kurul' },
  navigate: jest.fn(),
  setTitle: jest.fn(),
  open: () => () => undefined,
  products: {},
};
/** Core's row; another app each time, since a page keeps what it has loaded. */
let row: { id: string; name: string; url: string; module: Record<string, unknown> };
let made = 0;
function newRow() {
  const id = `notify${(made += 1)}`;
  const entry = `/_mf/${id}/sha-1b2c3d4/remoteEntry.js`;
  const integrity = `sha384-${'A'.repeat(64)}`;
  const pinned = { prefix: '/notify', contract: 1, version: 'sha-1b2c3d4', entry, integrity };
  return { id, name: 'Notify', url: 'https://notify.example.com', module: pinned };
}
let broken = false;
const App = () => {
  if (broken) throw new Error('broken while drawing');
  return (
    <>
      <h1>Özet</h1>
      <a href="#sends">Gönderimler</a>
    </>
  );
};
const menu = {
  section: { id: 'notify', label: 'Notify' },
  links: async () => [{ path: '/', label: 'Özet' }],
};

async function card(name = 'Notify') {
  const alert = await screen.findByRole('alert');
  within(alert).getByRole('heading', { level: 1, name: `${name} yüklenemedi` });
  return alert;
}
const retryIn = (alert: HTMLElement) => within(alert).getByRole('button', { name: 'Yeniden dene' });

/** The page's place: what holds the module's page, and may take the focus. */
async function expectFocusOnPage() {
  const heading = await screen.findByRole('heading', { level: 1, name: 'Özet' });
  await waitFor(() => expect(document.activeElement).toContainElement(heading));
  expect(document.activeElement).not.toBe(document.body);
  expect(document.activeElement).toHaveAttribute('tabindex', '-1');
}

function openPage() {
  return render(
    <ModuleHostContext.Provider value={host}>
      <ModulePlace prefix="/notify" />
    </ModuleHostContext.Provider>,
  );
}

beforeEach(() => {
  broken = false;
  row = newRow();
  get.mockReset();
  get.mockResolvedValue({ apps: [row] });
  loadRemote.mockReset();
  loadRemote.mockImplementation(async (name: string) => ({
    default: name.endsWith('/menu') ? menu : App,
  }));
  forgetShellApps();
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => jest.restoreAllMocks());

describe('a page whose module did not load', () => {
  it('puts the keyboard on the new card’s button, then on the page', async () => {
    const pointer = userEvent.setup();
    loadRemote
      .mockRejectedValueOnce(new Error('network'))
      .mockRejectedValueOnce(new Error('again'));
    openPage();
    const first = await card();
    expect(document.body).toHaveFocus();

    await pointer.click(retryIn(first));
    await waitFor(() => expect(first).not.toBeInTheDocument());
    // A new alert, so it is read out again
    const second = await card();
    await waitFor(() => expect(retryIn(second)).toHaveFocus());

    await pointer.keyboard('{Enter}');
    await expectFocusOnPage();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('does the same when core did not answer', async () => {
    const pointer = userEvent.setup();
    get.mockRejectedValueOnce(new Error('timeout')).mockRejectedValueOnce(new Error('timeout'));
    openPage();
    const first = await card('Sayfa');
    await pointer.click(retryIn(first));
    await waitFor(() => expect(first).not.toBeInTheDocument());
    const second = await card('Sayfa');
    await waitFor(() => expect(retryIn(second)).toHaveFocus());
    await pointer.keyboard('{Enter}');
    await expectFocusOnPage();
  });

  it('waits on the card while core is asked, with the keyboard still on it', async () => {
    const pointer = userEvent.setup();
    broken = true;
    openPage();
    const first = await card();
    let answer = (_: unknown) => {};
    get.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    await pointer.click(retryIn(first));
    await waitFor(() => expect(retryIn(first)).toHaveAttribute('aria-busy', 'true'));
    expect(retryIn(first)).toHaveFocus();

    // Broken again: a new card, read out and with the keyboard on it
    await act(async () => answer({ apps: [row] }));
    await waitFor(() => expect(first).not.toBeInTheDocument());
    const second = await card();
    await waitFor(() => expect(retryIn(second)).toHaveFocus());
    expect(retryIn(second)).not.toHaveAttribute('aria-busy');

    broken = false;
    await pointer.keyboard('{Enter}');
    await expectFocusOnPage();
  });
});

describe('a page core’s answer left out', () => {
  it('is not missing when the answer was incomplete, and opens when the next one has it', async () => {
    const Sidebar = () => <ModuleMenus apps={useShellApps(host.user.id)} />;
    jest.useFakeTimers();
    try {
      get.mockResolvedValueOnce({ apps: [], incomplete: true });
      render(
        <ModuleHostContext.Provider value={host}>
          <Sidebar />
          <ModulePlace prefix="/notify" />
        </ModuleHostContext.Provider>,
      );
      await act(() => jest.advanceTimersByTimeAsync(0));
      const alert = screen.getByRole('alert');
      expect(alert).toHaveTextContent('Sayfa yüklenemedi');
      act(() => retryIn(alert).focus());
      await act(() => jest.advanceTimersByTimeAsync(SHELL_FAILURE_TTL_MS));
    } finally {
      jest.useRealTimers();
    }
    await expectFocusOnPage();
  });

  it('opens by itself when only its own read failed, after the sidebar had a whole answer', async () => {
    const Sidebar = () => <ModuleMenus apps={useShellApps(host.user.id)} />;
    const draw = (page: boolean) => (
      <ModuleHostContext.Provider value={host}>
        <Sidebar />
        {page ? <ModulePlace prefix="/notify" /> : null}
      </ModuleHostContext.Provider>
    );
    jest.useFakeTimers();
    try {
      get.mockResolvedValueOnce({ apps: [] });
      const { rerender } = render(draw(false));
      await act(() => jest.advanceTimersByTimeAsync(SHELL_TTL_MS));
      get.mockRejectedValueOnce(new Error('timeout'));
      rerender(draw(true));
      await act(() => jest.advanceTimersByTimeAsync(0));
      expect(screen.getByRole('alert')).toHaveTextContent('Sayfa yüklenemedi');
      await act(() => jest.advanceTimersByTimeAsync(SHELL_FAILURE_TTL_MS));
    } finally {
      jest.useRealTimers();
    }
    expect(await screen.findByRole('heading', { level: 1, name: 'Özet' })).toBeInTheDocument();
  });
});

describe('a menu that did not load', () => {
  const Menu = () => <ModuleMenus apps={shellAppsFrom({ apps: [row] })} />;
  const failed = () => screen.findByRole('button', { name: 'Notify: Yüklenemedi · Yeniden dene' });

  it('puts the keyboard on the row again, then on the first link', async () => {
    const pointer = userEvent.setup();
    loadRemote
      .mockRejectedValueOnce(new Error('network'))
      .mockRejectedValueOnce(new Error('again'));
    render(
      <ModuleHostContext.Provider value={host}>
        <AppShell storageKey={null} sidebar={<Menu />}>
          İçerik
        </AppShell>
      </ModuleHostContext.Provider>,
    );
    const first = await failed();
    await pointer.click(first);
    await waitFor(() => expect(first).not.toBeInTheDocument());
    const second = await failed();
    await waitFor(() => expect(second).toHaveFocus());
    await pointer.keyboard('{Enter}');
    await waitFor(() => expect(screen.getByRole('link', { name: 'Özet' })).toHaveFocus());
  });

  it('puts it on the row again when the links cannot be drawn', async () => {
    const pointer = userEvent.setup();
    // Outside the shell skylcn-ui's row throws
    render(
      <ModuleHostContext.Provider value={host}>
        <Menu />
      </ModuleHostContext.Provider>,
    );
    const first = await failed();
    await pointer.click(first);
    await waitFor(() => expect(first).not.toBeInTheDocument());
    const second = await failed();
    await waitFor(() => expect(second).toHaveFocus());
  });
});
