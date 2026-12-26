import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import AppsPage from '@/app/(authorized)/(panel)/apps/page';
import CertificateTemplatesPage from '@/app/(authorized)/(panel)/certificates/templates/page';
import EventsPage from '@/app/(authorized)/(panel)/events/page';
import SeasonsPage from '@/app/(authorized)/(panel)/seasons/page';
import SeriesListPage from '@/app/(authorized)/(panel)/series/page';
import UrlsPage from '@/app/(authorized)/(panel)/urls/page';
import { BFF_CORE_PATH } from '@/lib/api/core';
import { SERIES_ROLES } from '@/test/series';

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn() }),
  usePathname: () => window.location.pathname,
  useSearchParams: () => new URLSearchParams(window.location.search),
}));
const mockUser = { id: 'yk', firstName: 'Y', lastName: 'K', roles: [], groups: ['/UYELER/YK'] };
jest.mock('@/context/AuthContext', () => ({ useAuth: () => ({ user: mockUser }) }));
jest.mock('@/components/scheduling/NewEventProvider', () => ({
  useNewEvent: () => ({ open: jest.fn(), canCreate: false }),
}));

/** core over the network: empty lists, and how often one address was asked. */
function core() {
  const asked: string[] = [];
  global.fetch = jest.fn(async (input: RequestInfo | URL) => {
    const path = String(input).replace(BFF_CORE_PATH, '');
    asked.push(path);
    const body = path.startsWith('/v1/users/me/capabilities')
      ? { ...SERIES_ROLES.yk, can: { 'apps.read': true } }
      : path.startsWith('/v1/dashboard/event-stats')
        ? { eventStats: [] }
        : [];
    return {
      ok: true,
      status: 200,
      headers: new Headers(),
      text: async () => JSON.stringify(body),
    };
  }) as unknown as typeof fetch;
  return (path: string) => {
    const same = asked.filter((one) => one.split('?')[0] === path);
    // Etkinlikler reads the list with one filter, then without: each address counts for itself
    return Math.max(0, ...same.map((one) => same.filter((other) => other === one).length));
  };
}

const original = global.fetch;
afterEach(() => {
  global.fetch = original;
});

describe('Yenile', () => {
  it.each([
    ['Etkinlikler', EventsPage, ['/v1/events', '/v1/dashboard/event-stats']],
    ['Seriler', SeriesListPage, ['/v1/series']],
    ['Sezonlar', SeasonsPage, ['/v1/seasons']],
    ['Kısa bağlantılar', UrlsPage, ['/v1/urls/all']],
    ['Sertifika şablonları', CertificateTemplatesPage, ['/v1/certificate-templates']],
    ['Uygulamalar', AppsPage, ['/v1/apps']],
  ])('reads core again on %s, though it answered a moment ago', async (_name, Page, paths) => {
    const times = core();
    const each = (count: number) =>
      paths.forEach((path) => expect([path, times(path)]).toEqual([path, count]));
    const first = render(<Page />);
    await waitFor(() => each(1));
    first.unmount();

    // Coming back to the page a moment later takes the kept answers
    render(<Page />);
    const again = await screen.findByRole('button', { name: 'Yenile' });
    each(1);
    await userEvent.setup().click(again);
    await waitFor(() => each(2));
  });
});
