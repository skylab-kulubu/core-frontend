import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { ModuleHostContext, type ModuleHost } from '@/lib/modules/host';
import { ModuleMenus } from './ModuleMenus';
import { ModulePlace } from './ModulePlace';

const get = jest.fn();
jest.mock('@/lib/api/shell', () => ({ shellApi: { get: () => get() } }));
jest.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NOT_FOUND');
  },
  usePathname: () => '/notify',
  useSearchParams: () => new URLSearchParams(),
}));
jest.mock('@module-federation/runtime', () => ({
  createInstance: () => {
    throw new Error('the federation is not to be started');
  },
}));

const host: ModuleHost = {
  user: { id: 'u1', name: 'Yasemin Kurul' },
  navigate: jest.fn(),
  setTitle: jest.fn(),
  open: () => () => undefined,
  products: {},
};
const inChrome = (children: ReactNode) => (
  <ModuleHostContext.Provider value={host}>{children}</ModuleHostContext.Provider>
);
const app = (module_?: unknown) => ({
  id: 'notify',
  name: 'Notify',
  url: 'https://notify.example.com',
  module: module_,
});

beforeEach(() => {
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => jest.restoreAllMocks());

describe('ModulePlace', () => {
  it('asks the panel’s own list, and asks again after no answer', async () => {
    const pointer = userEvent.setup();
    get.mockRejectedValueOnce(new Error('timeout'));
    render(inChrome(<ModulePlace prefix="/notify" />));
    expect(screen.getByRole('status')).toHaveTextContent('Yükleniyor');
    expect(await screen.findByRole('alert')).toHaveTextContent('Sayfa yüklenemedi');

    // A record the panel refuses: the module's own card
    get.mockResolvedValueOnce({ apps: [app({ prefix: '/notify' })] });
    await pointer.click(screen.getByRole('button', { name: 'Yeniden dene' }));
    expect(await screen.findByText('Notify yüklenemedi')).toBeInTheDocument();
  });

  it('is the missing page when the list has no module there', async () => {
    const { forgetShellApps } = await import('@/lib/use-shell-apps');
    forgetShellApps();
    get.mockResolvedValueOnce({ apps: [app()] });
    const missing = new Promise<unknown>((resolve) => {
      window.addEventListener('error', (event) => {
        event.preventDefault();
        resolve(event.error);
      });
    });
    render(inChrome(<ModulePlace prefix="/notify" />));
    expect(await missing).toEqual(new Error('NOT_FOUND'));
  });
});

describe('ModuleMenus', () => {
  it('is nothing for a person without a module', () => {
    const { container } = render(inChrome(<ModuleMenus apps={[app() as never]} />));
    expect(container).toBeEmptyDOMElement();
    expect(render(inChrome(<ModuleMenus apps={null} />)).container).toBeEmptyDOMElement();
  });
});
