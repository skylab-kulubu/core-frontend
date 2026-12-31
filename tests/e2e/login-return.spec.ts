import { expect, test, type Page } from '@playwright/test';
import { signIn } from './support/stand-in';

/**
 * The way back of a sign-in (src/lib/auth/return-to.ts) as the browser walks it: from the page asked
 * for, or the page whose session ended, over `/login` to the sign-in route, with the page's address
 * but never its search text. The route's own part (the cookie, the callback) is in its Jest tests.
 */
const EVENT = '/events/0b5c8a51-6f0e-4c1a-9d8e-1f2a3b4c5d01';

/** Answers the sign-in route in place of the panel and says what the page asked it for. */
async function signInRequest(page: Page): Promise<() => Promise<string>> {
  let asked: (address: string) => void;
  const address = new Promise<string>((resolve) => (asked = resolve));
  await page.route(
    (url) => url.pathname === '/api/auth/login',
    async (route) => {
      const url = new URL(route.request().url());
      asked(url.pathname + url.search);
      await route.fulfill({ contentType: 'text/plain', body: 'Keycloak' });
    },
  );
  return () => address;
}

const back = (page: string) => `/api/auth/login?returnTo=${encodeURIComponent(page)}`;

test.describe('Girişten sonra dönülecek sayfa', () => {
  test('oturumsuz açılan bağlantı girişe adresiyle gider, arama metni gitmez', async ({ page }) => {
    const asked = await signInRequest(page);
    await page.goto(`${EVENT}/participants?gorunum=girdi&q=ali%40example.test`);
    expect(await asked()).toBe(back(`${EVENT}/participants?gorunum=girdi`));
  });

  test('sayfa açıkken biten oturum aynı sayfaya döner', async ({ page, baseURL }) => {
    await signIn(page, baseURL!, {
      id: 'aaaaaaaa-0000-4000-8000-000000000018',
      first: 'Deneme',
      last: 'Üye',
      groups: [],
    });
    await page.route(
      (url) => url.pathname.startsWith('/api/bff/'),
      (route) => route.fulfill({ status: 401, json: { status: 401 } }),
    );
    const asked = await signInRequest(page);
    await page.goto('/seasons?view=all');
    expect(await asked()).toBe(back('/seasons?view=all'));
  });

  for (const outside of ['//evil.example', '/\\evil.example', '/api/auth/logout']) {
    test(`giriş sayfasına verilen ${outside} taşınmaz`, async ({ page }) => {
      const asked = await signInRequest(page);
      await page.goto(`/login?returnTo=${encodeURIComponent(outside)}`);
      expect(await asked()).toBe('/api/auth/login');
    });
  }
});
