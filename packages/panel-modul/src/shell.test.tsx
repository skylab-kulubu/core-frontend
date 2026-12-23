import { version } from '../package.json';
import { CONTRACT_MAJOR, PanelModuleAddressError } from './index.ts';
import {
  carriesContract,
  createPanelContext,
  moduleLocation,
  type PanelContextOptions,
  withTheme,
} from './shell.tsx';

const RESPONSE = { status: 200 } as Response;

function setUp(options: Partial<PanelContextOptions> = {}) {
  const navigate = jest.fn();
  const send = jest.fn(async () => RESPONSE);
  const ctx = createPanelContext({
    prefix: '/notify',
    product: 'skynotify',
    user: { id: 'u1', name: 'Ada' },
    theme: 'dark',
    navigate,
    send,
    reportError: jest.fn(),
    setTitle: jest.fn(),
    products: {},
    ...options,
  });
  return { ctx, navigate, send };
}

describe('createPanelContext', () => {
  it('opens pages under the prefix', () => {
    const { ctx, navigate } = setUp();
    expect(ctx.href('/sends')).toBe('/notify/sends');
    ctx.navigate('/sends?page=2');
    expect(navigate).toHaveBeenLastCalledWith('/notify/sends?page=2', {
      replace: false,
      scroll: true,
    });
    ctx.navigate('/', { replace: true, scroll: false });
    expect(navigate).toHaveBeenLastCalledWith('/notify', { replace: true, scroll: false });
  });

  it.each(['//evil.example', '/../users', '/a%2f..%2fusers', 'javascript:alert(1)'])(
    'never hands %s to the router or the server',
    async (to) => {
      const { ctx, navigate, send } = setUp();
      expect(() => ctx.href(to)).toThrow(PanelModuleAddressError);
      expect(() => ctx.navigate(to)).toThrow(PanelModuleAddressError);
      await expect(ctx.bff(to)).rejects.toThrow(PanelModuleAddressError);
      expect(navigate).not.toHaveBeenCalled();
      expect(send).not.toHaveBeenCalled();
    },
  );

  it("calls the product's own API", async () => {
    const { ctx, send } = setUp();
    const signal = new AbortController().signal;
    await expect(
      ctx.bff('/v1/sends?page=2', {
        method: 'POST',
        body: '{}',
        signal,
        headers: { 'Content-Type': 'application/json' },
      }),
    ).resolves.toBe(RESPONSE);
    expect(send).toHaveBeenCalledWith(
      '/api/bff/skynotify/v1/sends?page=2',
      { method: 'POST', body: '{}', signal, mode: 'same-origin', credentials: 'same-origin' },
      { 'content-type': 'application/json' },
    );
  });

  it("does not reach another product's API", async () => {
    const { ctx, send } = setUp();
    await expect(ctx.bff('/../core/v1/users')).rejects.toThrow(PanelModuleAddressError);
    await expect(ctx.bff('/v1/sends#x')).rejects.toThrow(PanelModuleAddressError);
    expect(send).not.toHaveBeenCalled();
  });

  it("drops a module's own credentials and settings of the panel", async () => {
    const { ctx, send } = setUp();
    await ctx.bff('/v1/sends', {
      mode: 'cors',
      credentials: 'include',
      headers: { Authorization: 'Bearer x', 'X-Admin-Request': '0', Accept: 'application/json' },
    });
    expect(send).toHaveBeenCalledWith(
      '/api/bff/skynotify/v1/sends',
      { mode: 'same-origin', credentials: 'same-origin' },
      { accept: 'application/json' },
    );
  });

  it('has nothing beyond the contract, so no token', () => {
    expect(Object.keys(setUp().ctx).sort()).toEqual(
      [
        'bff',
        'href',
        'navigate',
        'productUrl',
        'refreshMenu',
        'reportError',
        'setTitle',
        'theme',
        'user',
      ].sort(),
    );
  });

  it('cannot be changed by a module, in either theme', () => {
    const { ctx } = setUp();
    const light = withTheme(ctx, 'light');
    expect(light).toEqual({ ...ctx, theme: 'light' });
    expect(withTheme(ctx, 'dark')).toBe(ctx);
    for (const given of [ctx, light]) {
      expect(Object.isFrozen(given)).toBe(true);
      expect(Object.isFrozen(given.user)).toBe(true);
    }
  });

  it("gives another product's address only when the panel knows a web address", () => {
    const { ctx } = setUp({
      products: {
        forms: 'https://forms.example/admin',
        bad: 'javascript:alert(1)',
        none: undefined,
      },
    });
    expect(ctx.productUrl('forms')).toBe('https://forms.example/admin');
    for (const name of ['bad', 'none', 'mail', 'constructor', '']) {
      expect(ctx.productUrl(name)).toBeNull();
    }
  });

  it.each(['notify', '/', '/a/b', '//evil.example', '/..', '/Notify'])(
    'refuses the prefix %s',
    (prefix) => {
      expect(() => setUp({ prefix })).toThrow('prefix');
    },
  );

  it.each(['', '../core', 'a/b'])('refuses the product %s', (product) => {
    expect(() => setUp({ product })).toThrow('product');
  });
});

describe('moduleLocation', () => {
  it('reads the open page from the module root', () => {
    expect(moduleLocation('/notify', '/notify')).toEqual({ pathname: '/', path: [], search: '' });
    expect(moduleLocation('/notify', '/notify/people/%C5%9F%40x.com', 'page=2')).toEqual({
      pathname: '/people/%C5%9F%40x.com',
      path: ['people', 'ş@x.com'],
      search: '?page=2',
    });
  });

  it("is null for someone else's page", () => {
    expect(moduleLocation('/notify', '/users')).toBeNull();
    expect(moduleLocation('/notify', '/notify/a%2F..')).toBeNull();
  });
});

describe('carriesContract', () => {
  it('takes only a major the panel carries', () => {
    expect(carriesContract(CONTRACT_MAJOR)).toBe(true);
    for (const other of [CONTRACT_MAJOR + 1, 0, '1', null, undefined, NaN]) {
      expect(carriesContract(other)).toBe(false);
    }
    expect(carriesContract(1, [1, 2])).toBe(true);
  });
});

it("is the package's own major version", () => {
  expect(Number(version.split('.')[0])).toBe(CONTRACT_MAJOR);
});
