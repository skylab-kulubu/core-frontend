import { listMyForms, readFormBrand, setFormGate } from './skyforms';

function answer(status: number, body: unknown) {
  const text = JSON.stringify(body);
  return Promise.resolve({ ok: status < 400, status, text: () => Promise.resolve(text) });
}

const fetchMock = jest.fn();

beforeEach(() => {
  fetchMock.mockReset();
  global.fetch = fetchMock as unknown as typeof fetch;
});

describe('readFormBrand', () => {
  it('reads the theme from the form’s public meta', async () => {
    fetchMock.mockReturnValue(
      answer(200, { success: true, data: { title: 'Kayıt', brand: 'artlab' } }),
    );
    await expect(readFormBrand('f1')).resolves.toBe('artlab');
    // Through the panel's server, which adds the session's token (ADR-0058)
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('/api/bff/forms/api/forms/f1/meta');
    expect(init.credentials).toBe('same-origin');
    expect(init.headers).toEqual({ 'X-Admin-Request': '1' });
  });

  it('reads it from a closed or not yet open form’s answer too (410)', async () => {
    fetchMock.mockReturnValue(
      answer(410, {
        status: 'NotAvailable',
        data: { title: 'Kayıt', description: null, brand: 'artlab' },
        message: 'Bu form şu anda yanıt kabul etmiyor.',
      }),
    );
    await expect(readFormBrand('f1')).resolves.toBe('artlab');
  });

  it('is null for SKY LAB’s own look, a closed form without one, or a missing form', async () => {
    fetchMock.mockReturnValueOnce(
      answer(200, { success: true, data: { title: 'Kayıt', brand: null } }),
    );
    await expect(readFormBrand('f1')).resolves.toBeNull();
    fetchMock.mockReturnValueOnce(answer(410, { success: false, message: 'Kapalı' }));
    await expect(readFormBrand('f1')).resolves.toBeNull();
    fetchMock.mockReturnValueOnce(answer(404, { success: false }));
    await expect(readFormBrand('f1')).resolves.toBeNull();
  });
});

describe('Forms calls through the panel’s server', () => {
  it('sends the list without its trailing slash, which the server puts back', async () => {
    fetchMock.mockReturnValue(answer(200, { success: true, data: { items: [], totalCount: 0 } }));
    await listMyForms({ search: 'kayıt' });
    expect(fetchMock.mock.calls[0][0]).toBe(
      '/api/bff/forms/api/admin/forms?Page=1&PageSize=20&SortBy=updatedAt&SortDirection=descending&Search=kay%C4%B1t',
    );
  });

  it('writes a form back as JSON, never with a token of its own', async () => {
    const form = {
      id: 'f1',
      title: 'Kayıt',
      schema: [],
      status: 1,
      allowAnonymousResponses: false,
      allowMultipleResponses: false,
      requiresManualReview: false,
    };
    fetchMock
      .mockReturnValueOnce(answer(200, { success: true, data: form }))
      .mockReturnValueOnce(answer(200, { success: true, data: form }));
    await expect(setFormGate('f1', true)).resolves.toBe('open');
    const [url, init] = fetchMock.mock.calls[1];
    expect(url).toBe('/api/bff/forms/api/admin/forms/f1');
    expect(init.method).toBe('PUT');
    expect(init.headers).toEqual({ 'Content-Type': 'application/json', 'X-Admin-Request': '1' });
    expect(JSON.parse(init.body).status).toBe(2);
  });
});
