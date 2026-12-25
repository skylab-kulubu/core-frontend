import type { ModuleEvent } from './telemetry';

const MODULE = { id: 'notify', version: 'sha-1b2c3d4' };
const realFetch = global.fetch;
let fetched: jest.Mock;
let report: typeof import('./report');

beforeEach(async () => {
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  fetched = jest.fn(async () => undefined);
  global.fetch = fetched as unknown as typeof fetch;
  jest.resetModules();
  report = await import('./report');
});
afterEach(() => {
  global.fetch = realFetch;
  jest.restoreAllMocks();
});

const sent = (): ModuleEvent[] => fetched.mock.calls.map(([, init]) => JSON.parse(init.body));
const named = (name: string, message = '') => Object.assign(new Error(message), { name });

it.each([
  [new Error('refused: integrity'), 'refused'],
  [new Error('./app: no answer in 20000 ms'), 'timeout'],
  [new Error('#RUNTIME-008 ScriptNetworkError: Script "/_mf/x.js" timed out.'), 'timeout'],
  [new Error('#RUNTIME-008 ScriptNetworkError: Failed to load script "/_mf/x.js"'), 'script'],
  [new Error('#RUNTIME-008 ScriptExecutionError: Script "/_mf/x.js" threw'), 'code'],
  [named('ChunkLoadError'), 'script'],
  [new TypeError('./app is not a component'), 'code'],
  [named('Ayşe'), 'other'],
  ['Ayşe', 'other'],
])('sends the kind of %s, never its words', (error, kind) => {
  report.reportModuleError(MODULE, error, { stage: './app' }, 12);
  expect(sent()).toEqual([
    { module: 'notify', version: 'sha-1b2c3d4', stage: 'app', ms: 12, error: kind },
  ]);
  expect(console.error).toHaveBeenCalledWith(
    'panel module notify sha-1b2c3d4',
    { stage: './app' },
    error,
  );
});

it.each([
  [{ stage: './menu' }, 'menu'],
  [{ stage: 'draw' }, 'draw'],
  [{ menu: 'notify' }, 'links'],
  [{ link: '/people?q=ayse' }, 'module'],
  [{}, 'module'],
])('names the step of %j and sends nothing else of it', (info, stage) => {
  report.reportModuleError(MODULE, new Error('x'), info);
  expect(sent()).toEqual([{ module: 'notify', version: 'sha-1b2c3d4', stage, error: 'other' }]);
});

it('stops after 30 a page, and a report that fails is let go', () => {
  fetched.mockRejectedValue(new TypeError('offline'));
  for (let i = 0; i < 40; i += 1) report.reportModuleLoad(MODULE, 'menu', 5);
  expect(fetched).toHaveBeenCalledTimes(30);
});
