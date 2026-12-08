import { BFF_CORE_PATH } from '@/lib/api/core';
import { ticketsApi } from '@/lib/api/tickets';

function jsonRes(body: unknown, status = 201): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => JSON.stringify(body),
    json: async () => body,
  } as Response;
}

describe('ticketsApi.createDoorQr', () => {
  it('asks for the door, display or static class', async () => {
    const urls: string[] = [];
    global.fetch = jest.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      urls.push(url);
      return jsonRes({ token: 'v1.s.x', svg: '<svg/>' });
    }) as typeof fetch;
    await ticketsApi.createDoorQr('s1');
    await ticketsApi.createDoorQr('s1', 'display');
    await ticketsApi.createDoorQr('s1', 'static');
    expect(urls).toEqual([
      `${BFF_CORE_PATH}/v1/sessions/s1/door-qr?svg=1`,
      `${BFF_CORE_PATH}/v1/sessions/s1/door-qr?svg=1&use=display`,
      `${BFF_CORE_PATH}/v1/sessions/s1/door-qr?svg=1&use=static`,
    ]);
  });
});
