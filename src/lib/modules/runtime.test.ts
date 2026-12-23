import type { ModuleFederationRuntimePlugin } from '@module-federation/runtime';
import type { PanelModule } from './registry';

const calls: string[] = [];
const loadRemote = jest.fn();
const registerRemotes = jest.fn((_remotes: { name: string; entry: string }[]) => {
  calls.push('registerRemotes');
});
const initializeSharing = jest.fn((..._args: unknown[]) => {
  calls.push('initializeSharing');
  return [];
});
const createInstance = jest.fn((_options: unknown) => ({
  initializeSharing,
  registerRemotes,
  loadRemote,
}));
jest.mock('@module-federation/runtime', () => ({
  createInstance: (options: unknown) => createInstance(options),
}));
const readShellApps = jest.fn();
jest.mock('@/lib/use-shell-apps', () => ({
  forgetShellApps: jest.fn(),
  readShellApps: () => readShellApps(),
}));

const MODULE: PanelModule = {
  id: 'notify',
  name: 'Notify',
  prefix: '/notify',
  contract: 1,
  version: 'sha-1b2c3d4',
  entry: '/_mf/notify/sha-1b2c3d4/remoteEntry.js',
  integrity: `sha384-${'A'.repeat(64)}`,
};
const URL_OF_ENTRY = `http://localhost${MODULE.entry}`;
const App = () => null;
const menuOf = (links: unknown) => ({
  default: { section: { id: 'notify', label: 'Notify' }, links: () => links },
});

type Runtime = typeof import('./runtime');
let runtime: Runtime;
let logged: jest.SpyInstance;

beforeEach(async () => {
  calls.length = 0;
  jest.clearAllMocks();
  loadRemote.mockReset();
  loadRemote.mockImplementation(async () => {
    calls.push('loadRemote');
    return { default: App };
  });
  logged = jest.spyOn(console, 'error').mockImplementation(() => undefined);
  jest.resetModules();
  runtime = await import('./runtime');
});
afterEach(() => logged.mockRestore());

const createScript = (url: string) =>
  (
    runtime.onlyPinnedEntries.createScript as NonNullable<
      ModuleFederationRuntimePlugin['createScript']
    >
  )({ url } as never) as { script: HTMLScriptElement; timeout: number };

describe('loadPart', () => {
  it('registers what the panel shares, every version of it, before the first module', async () => {
    await runtime.loadPart(MODULE, 'app');
    expect(calls).toEqual(['initializeSharing', 'registerRemotes', 'loadRemote']);
    expect(initializeSharing).toHaveBeenCalledWith('default', { strategy: 'loaded-first' });
    const { shared } = createInstance.mock.calls[0][0] as unknown as {
      shared: Record<string, { version: string; shareConfig: unknown }>;
    };
    expect(shared['@skylab-kulubu/panel-modul']).toMatchObject({
      version: expect.stringMatching(/^1\.\d+\.\d+$/),
      shareConfig: { singleton: false, requiredVersion: expect.stringMatching(/^\^1\./) },
    });
    for (const name of ['react', 'react/jsx-runtime', 'react-dom', '@skylab-kulubu/skylcn-ui']) {
      expect(shared[name].shareConfig).toEqual({ singleton: true, requiredVersion: false });
    }
  });

  it('loads a module once, at the address of its pinned build, under the product’s name', async () => {
    const [first, second] = [runtime.loadPart(MODULE, 'app'), runtime.loadPart(MODULE, 'app')];
    expect(await first).toBe(App);
    expect(second).toBe(first);
    expect(registerRemotes).toHaveBeenCalledWith([
      { name: 'skynotify', entry: URL_OF_ENTRY, type: 'global' },
    ]);
    expect(loadRemote.mock.calls).toEqual([['skynotify/app']]);
  });

  it('puts the digest on the entry’s script and refuses every other address', async () => {
    expect(() => createScript(URL_OF_ENTRY)).toThrow('refused');
    await runtime.loadPart(MODULE, 'app');
    const { script } = createScript(URL_OF_ENTRY);
    expect(script.src).toBe(URL_OF_ENTRY);
    expect(script.integrity).toBe(MODULE.integrity);
    expect(script.crossOrigin).toBe('anonymous');
    for (const url of [
      'https://evil.example/_mf/notify/sha-1b2c3d4/remoteEntry.js',
      'http://localhost/_mf/notify/sha-0000001/remoteEntry.js',
      `${URL_OF_ENTRY}?x`,
    ]) {
      expect(() => createScript(url)).toThrow('refused');
    }
  });

  it.each([
    ['a refused record', { refused: 'entry' }],
    ['a contract the panel does not carry', { contract: 2 }],
    ['no digest', { integrity: '' }],
  ])('never reaches the federation with %s', async (_what, change) => {
    await expect(runtime.loadPart({ ...MODULE, ...change }, 'app')).rejects.toThrow('refused');
    expect(createInstance).not.toHaveBeenCalled();
    expect(logged).toHaveBeenCalled();
  });

  it('tries again after a load that failed', async () => {
    loadRemote.mockRejectedValueOnce(new Error('network'));
    await expect(runtime.loadPart(MODULE, 'app')).rejects.toThrow('network');
    expect(await runtime.loadPart(MODULE, 'app')).toBe(App);
  });

  it('starts the federation again after a start that failed', async () => {
    createInstance.mockImplementationOnce(() => {
      throw new Error('no federation');
    });
    await expect(runtime.loadPart(MODULE, 'app')).rejects.toThrow('no federation');
    expect(await runtime.loadPart(MODULE, 'app')).toBe(App);
  });

  it('keeps a stylesheet that arrives while the module is not open off the panel', async () => {
    const { switchModuleStyles } = await import('./styles');
    const arrive = async (href: string) => {
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = href;
      document.head.append(link);
      await Promise.resolve();
      return link;
    };
    await runtime.loadPart(MODULE, 'app');
    const early = await arrive('/_mf/notify/sha-1b2c3d4/static/css/app.css');
    expect(early.media).toBe('not all');
    switchModuleStyles('notify', true);
    expect(early.media).toBe('all');
    expect((await arrive('/_mf/notify/sha-1b2c3d4/static/css/lazy.css')).media).toBe('all');
    switchModuleStyles('notify', false);
    expect((await arrive('/_mf/notify/sha-1b2c3d4/static/css/late.css')).media).toBe('not all');
    expect((await arrive('/_next/static/css/panel.css')).media).toBe('');
    document.head.replaceChildren();
  });

  it('stays with the build a page began with', async () => {
    await runtime.loadPart(MODULE, 'menu').catch(() => undefined);
    await runtime.loadPart({ ...MODULE, version: 'sha-9f8e7d6' }, 'app');
    expect(registerRemotes).toHaveBeenCalledTimes(1);
  });

  it('does not wait forever', async () => {
    jest.useFakeTimers();
    try {
      loadRemote.mockReturnValue(new Promise(() => undefined));
      const late = expect(runtime.loadPart(MODULE, 'app')).rejects.toThrow('no answer');
      await jest.advanceTimersByTimeAsync(runtime.LOAD_TIMEOUT_MS);
      await late;
    } finally {
      jest.useRealTimers();
    }
  });

  it('takes only a component as ./app and a menu as ./menu', async () => {
    loadRemote.mockResolvedValue({ default: 'x' });
    await expect(runtime.loadPart(MODULE, 'app')).rejects.toThrow('./app');
    await expect(runtime.loadPart(MODULE, 'menu')).rejects.toThrow('./menu');
    loadRemote.mockResolvedValue(null);
    await expect(runtime.loadPart(MODULE, 'menu')).rejects.toThrow('./menu');
  });

  it('hands the sidebar only what it can draw', async () => {
    const read = async (links: unknown) => {
      loadRemote.mockResolvedValueOnce(menuOf(links));
      jest.resetModules();
      runtime = await import('./runtime');
      return (await runtime.loadPart(MODULE, 'menu')).links({} as never);
    };
    expect(
      await read([{ path: '/', label: 'Özet', icon: 7, badge: '3', group: null, extra: {} }]),
    ).toEqual([{ path: '/', label: 'Özet', icon: undefined, badge: undefined, group: undefined }]);
    await expect(read([{ path: '/', label: { tr: 'Özet' } }])).rejects.toThrow('label');
    await expect(read({})).rejects.toThrow('not a list');
  });
});

describe('retryHere', () => {
  it('tries on the page while core names the same build, or does not answer', async () => {
    readShellApps.mockResolvedValueOnce({
      apps: [{ id: 'notify', module: { ...MODULE } }],
      incomplete: false,
    });
    expect(await runtime.retryHere(MODULE, 'u1')).toBe(true);
    readShellApps.mockResolvedValueOnce(null);
    expect(await runtime.retryHere(MODULE, 'u1')).toBe(true);
  });

  it('does not reload the page, and with it a form not yet saved, when core names no build', async () => {
    readShellApps.mockResolvedValueOnce({ apps: [], incomplete: true });
    expect(await runtime.retryHere(MODULE, 'u1')).toBe(true);
    readShellApps.mockResolvedValueOnce({ apps: [], incomplete: false });
    expect(await runtime.retryHere(MODULE, 'u1')).toBe(true);
  });
});
