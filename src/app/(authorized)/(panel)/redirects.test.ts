/** @jest-environment node */

import CertificateJobsRedirect from '@/app/(authorized)/(panel)/certificates/jobs/page';
import IssuedCertificatesRedirect from '@/app/(authorized)/(panel)/certificates/issued/page';
import EditCompetitorRedirect from '@/app/(authorized)/(panel)/competitors/[id]/edit/page';
import NewCompetitorRedirect from '@/app/(authorized)/(panel)/competitors/new/page';
import CompetitorsRedirect from '@/app/(authorized)/(panel)/competitors/page';
import OldAnnouncementEditor from '@/app/(authorized)/(panel)/announcements/[id]/edit/page';
import MediaRedirect from '@/app/(authorized)/(panel)/media/page';
import QrPage from '@/app/(authorized)/(panel)/qr/page';
import { redirectTarget } from '@/test/server/redirect';

jest.mock('next/navigation', () => jest.requireActual('@/test/server/redirect').navigation);

const query = (search: Record<string, string> = {}) => Promise.resolve(search);

describe('removed global pages', () => {
  it('sends /media to the events, whose Dosyalar page holds the files', async () => {
    expect(await redirectTarget(() => MediaRedirect())).toBe('/events');
  });

  it.each([
    ['Verilenler', IssuedCertificatesRedirect],
    ['Üretim işleri', CertificateJobsRedirect],
  ])('sends the old %s page to the event Sertifikalar tab', async (_name, Redirect) => {
    expect(await redirectTarget(() => Redirect({ searchParams: query({ eventId: 'e1' }) }))).toBe(
      '/events/e1/certificates',
    );
    expect(await redirectTarget(() => Redirect({ searchParams: query() }))).toBe('/events');
  });

  it('sends the old competitor list and form to the event Yarışma tab, a record to its page', async () => {
    expect(
      await redirectTarget(() => CompetitorsRedirect({ searchParams: query({ eventId: 'e1' }) })),
    ).toBe('/events/e1/competition');
    expect(await redirectTarget(() => CompetitorsRedirect({ searchParams: query() }))).toBe(
      '/events',
    );
    expect(
      await redirectTarget(() => NewCompetitorRedirect({ searchParams: query({ eventId: 'e1' }) })),
    ).toBe('/events/e1/competition');
    expect(await redirectTarget(() => NewCompetitorRedirect({ searchParams: query() }))).toBe(
      '/events',
    );
    expect(
      await redirectTarget(() =>
        EditCompetitorRedirect({
          params: Promise.resolve({ id: 'c1' }),
          searchParams: query({ eventId: 'e1' }),
        }),
      ),
    ).toBe('/events/e1/competition/c1');
    expect(
      await redirectTarget(() =>
        EditCompetitorRedirect({ params: Promise.resolve({ id: 'c1' }), searchParams: query() }),
      ),
    ).toBe('/events');
  });

  it('sends the old announcement editor to the record’s own page', async () => {
    expect(
      await redirectTarget(() => OldAnnouncementEditor({ params: Promise.resolve({ id: 'n1' }) })),
    ).toBe('/announcements/n1');
  });
});

describe('the door', () => {
  it('sends the old /qr?eventId= links to the event’s one door address', async () => {
    expect(await redirectTarget(() => QrPage({ searchParams: query({ eventId: 'e 1' }) }))).toBe(
      '/events/e%201/door',
    );
  });

  it('keeps /qr as the list of the person’s doors', async () => {
    expect(await redirectTarget(() => QrPage({ searchParams: query() }))).toBeNull();
  });
});
