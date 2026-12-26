import { coreCallUrl } from './core-call';

type Core = {
  answer: (method: string, url: URL, body: unknown) => { status: number; json: unknown };
};

/** `fetch` answered by a stand-in core of the competition `c1`, with what was sent to it. */
export function coreFetchOf(core: () => Core) {
  const sent: Array<{ name: string; body: unknown }> = [];
  return {
    /** The bodies of the requests of this name, "PATCH stages/st1". */
    bodies: (name: string) => sent.filter((one) => one.name === name).map(({ body }) => body),
    fetch: (async (input: RequestInfo | URL, init: RequestInit = {}) => {
      const url = coreCallUrl(input);
      const method = init.method ?? 'GET';
      const body = typeof init.body === 'string' ? JSON.parse(init.body) : init.body;
      sent.push({ name: `${method} ${url.pathname.replace('/v1/competitions/c1/', '')}`, body });
      const { status, json } = core().answer(method, url, body);
      return {
        ok: status < 300,
        status,
        headers: new Headers(),
        text: async () => (status === 204 ? '' : JSON.stringify(json)),
      } as Response;
    }) as typeof fetch,
  };
}
