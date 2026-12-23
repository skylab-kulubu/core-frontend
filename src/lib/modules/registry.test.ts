/** @jest-environment node */

import { PHASE_DEVELOPMENT_SERVER } from 'next/constants';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { saveEnv } from '@/test/server/env';
import { isModulePrefix, moduleAt, moduleOf, moduleProduct, RESERVED_SEGMENTS } from './registry';

const NOTIFY = { id: 'notify', name: 'Notify' };
const DIGEST = `sha384-${'A'.repeat(64)}`;
const RECORD = {
  prefix: '/notify',
  contract: 1,
  version: 'sha-1b2c3d4',
  entry: '/_mf/notify/sha-1b2c3d4/remoteEntry.js',
  integrity: DIGEST,
};

/** The first segments of the app's own routes: a route group's folders count as its parent's. */
function topSegments(folder: string): string[] {
  return readdirSync(folder, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .flatMap(({ name }) => {
      if (/^\(.*\)$/.test(name)) return topSegments(join(folder, name));
      return name.startsWith('[') ? [] : [name];
    });
}

describe('the panel’s own addresses', () => {
  afterEach(saveEnv('NEXT_PUBLIC_INCLUDE_PLAYGROUND'));

  async function rewritten(): Promise<string[]> {
    process.env.NEXT_PUBLIC_INCLUDE_PLAYGROUND = 'true';
    jest.resetModules();
    const { default: config } = await import('../../../next.config');
    const rewrites = await config(PHASE_DEVELOPMENT_SERVER).rewrites!();
    const rows = Array.isArray(rewrites) ? rewrites : (rewrites.afterFiles ?? []);
    return [...new Set(rows.map(({ source }) => source.split('/')[1]))];
  }

  it('are all kept from the modules, and nothing else is but what core also keeps', async () => {
    const root = process.cwd();
    const served = readdirSync(join(root, 'public'), { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map(({ name }) => name);
    const real = new Set([
      ...topSegments(join(root, 'src/app')),
      ...served,
      ...(await rewritten()),
      // The playground's own files, copied into public/ by the Dockerfile
      'playground-assets',
    ]);
    // Both names have no page today; core keeps them all the same
    expect([...RESERVED_SEGMENTS].sort()).toEqual([...real, 'admin', 'logout'].sort());
    for (const name of real) expect(isModulePrefix(`/${name}`)).toBe(false);
  });
});

describe('moduleOf', () => {
  it('reads core’s record', () => {
    expect(moduleOf(NOTIFY, RECORD)).toEqual({ ...NOTIFY, ...RECORD });
  });

  it('is nothing for an app without one', () => {
    expect(moduleOf(NOTIFY, undefined)).toBeUndefined();
    expect(moduleOf(NOTIFY, null)).toBeUndefined();
  });

  it.each([
    ['the panel’s own path', { prefix: '/users' }, 'prefix'],
    ['two segments', { prefix: '/notify/x' }, 'prefix'],
    ['a version of another form', { version: '1.2.3' }, 'version'],
    ['another origin', { entry: `https://evil.example${RECORD.entry}` }, 'entry'],
    ['another origin without a scheme', { entry: `//evil.example${RECORD.entry}` }, 'entry'],
    ['a way out of the path', { entry: '/_mf/notify/../remoteEntry.js' }, 'entry'],
    ['another app’s files', { entry: '/_mf/forms/sha-1b2c3d4/remoteEntry.js' }, 'entry'],
    ['another version’s files', { entry: '/_mf/notify/sha-0b2c3d4/remoteEntry.js' }, 'entry'],
    ['a query', { entry: `${RECORD.entry}?x` }, 'entry'],
    ['no digest', { integrity: undefined }, 'integrity'],
    ['a weaker digest', { integrity: `sha256-${'A'.repeat(43)}=` }, 'integrity'],
    ['a second digest', { integrity: `${DIGEST} ${DIGEST}` }, 'integrity'],
  ])('keeps a record with %s, refused', (_what, change, refused) => {
    expect(moduleOf(NOTIFY, { ...RECORD, ...change })).toMatchObject({ ...NOTIFY, refused });
  });

  it('refuses anything that is not a record', () => {
    for (const raw of ['x', 7, [], {}]) {
      expect(moduleOf(NOTIFY, raw)).toMatchObject({ prefix: null, refused: 'prefix' });
    }
  });

  describe('with a module’s own dev server', () => {
    afterEach(saveEnv('NEXT_PUBLIC_PANEL_MODULES_DEV'));
    const setNodeEnv = (value: string) =>
      Object.defineProperty(process.env, 'NODE_ENV', { value, configurable: true });
    const before = process.env.NODE_ENV!;
    afterEach(() => setNodeEnv(before));

    it('takes it in `next dev` alone', () => {
      process.env.NEXT_PUBLIC_PANEL_MODULES_DEV = 'notify';
      expect(moduleOf(NOTIFY, RECORD)?.version).toBe('sha-1b2c3d4');
      setNodeEnv('development');
      expect(moduleOf(NOTIFY, undefined)).toMatchObject({
        prefix: '/notify',
        entry: '/_mf/notify/sha-0000000/remoteEntry.js',
        integrity: '',
      });
      expect(moduleOf({ id: 'forms', name: 'Forms' }, undefined)).toBeUndefined();
    });
  });
});

it('finds the module of a prefix', () => {
  const module_ = moduleOf(NOTIFY, RECORD);
  expect(moduleAt([{}, { module: module_ }], '/notify')).toBe(module_);
  expect(moduleAt([{ module: module_ }], '/forms')).toBeNull();
});

it('names a product by its app id unless it has another name', () => {
  expect(moduleProduct('notify')).toBe('skynotify');
  expect(moduleProduct('forms')).toBe('forms');
  expect(moduleProduct('constructor')).toBe('constructor');
});
