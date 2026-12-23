import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import EventCertificatesPage from '@/app/(authorized)/(panel)/events/[id]/(workspace)/certificates/page';
import { certificatesApi } from '@/lib/api/certificates';
import { ProblemError } from '@/lib/api/core';
import { eventsApi } from '@/lib/api/events';
import { ticketsApi } from '@/lib/api/tickets';
import {
  primeEventWorkspace,
  renderEventTab,
  signInAs,
  workspaceEvent,
} from '@/test/event-workspace';

jest.mock('next/navigation', () => jest.requireActual('@/test/event-workspace').navigationModule);
jest.mock('@/context/AuthContext', () => jest.requireActual('@/test/event-workspace').authModule);
jest.mock('@/lib/api/events', () => jest.requireActual('@/test/event-workspace').eventsModule);
jest.mock(
  '@/lib/api/eventDays',
  () => jest.requireActual('@/test/event-workspace').eventDaysModule,
);
jest.mock('@/lib/api/sessions', () =>
  jest.requireActual('@/test/event-workspace').sessionsModule(),
);
jest.mock('@/lib/api/tickets', () => jest.requireActual('@/test/event-workspace').ticketsModule);
jest.mock('@/lib/api/identity', () => jest.requireActual('@/test/event-workspace').identityModule);
jest.mock(
  '@/lib/api/competitors',
  () => jest.requireActual('@/test/event-workspace').competitorsModule,
);
jest.mock('@/lib/api/teams', () => jest.requireActual('@/test/event-workspace').teamsModule);
jest.mock('@/lib/api/seasons', () => jest.requireActual('@/test/event-workspace').seasonsModule);
jest.mock('@/lib/scheduling/save-event', () =>
  jest.requireActual('@/test/event-workspace').saveEventModule(),
);
jest.mock('@/lib/api/certificates', () => ({
  certificatesApi: {
    summary: jest.fn(),
    templates: jest.fn().mockResolvedValue([]),
    listIssued: jest.fn().mockResolvedValue([]),
    rule: jest.fn(() => Promise.reject(new Error('404'))),
    attendance: jest.fn(),
    eventTemplate: jest.fn(),
    resolve: jest.fn(),
  },
}));

describe('Event Sertifikalar tab', () => {
  beforeEach(primeEventWorkspace);

  it('keeps the certificates from a reader who opens the tab by its address', async () => {
    signInAs(['/UYELER/ARGE/WEBLAB']);
    (ticketsApi.listDoorEvents as jest.Mock).mockResolvedValue([
      { id: 'e1', name: 'GeceKodu', ownerTeam: 'GECEKODU' },
    ]);
    await renderEventTab(<EventCertificatesPage />, '/events/e1/certificates');
    expect(await screen.findByText('Bu sayfaya erişimin yok')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Sertifikalar' })).not.toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Sertifikalar' })).not.toBeInTheDocument();
  });

  it('shows who edits the event, without a certificate role, the rule and the template only', async () => {
    // A GECEKODU member: the team's rule lets members edit its events
    signInAs(['/UYELER/ORGANIZASYON/GECEKODU']);
    (certificatesApi.eventTemplate as jest.Mock).mockResolvedValue({
      resolution: {
        source: 'ownerTeam',
        template: {
          id: 't-team',
          name: 'GECEKODU sertifikası',
          ownerTeam: 'GECEKODU',
          system: false,
        },
        version: { version: 2 },
      },
      eventTemplate: null,
      choices: [],
    });
    await renderEventTab(<EventCertificatesPage />, '/events/e1/certificates');

    const menu = screen.getByRole('navigation', { name: 'Etkinlik' });
    expect(within(menu).getByRole('link', { name: /^Sertifikalar/ })).toBeInTheDocument();
    expect(await screen.findByText('GECEKODU ekip şablonu · v2')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Etkinliğe özel şablon oluştur' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ekip şablonlarından seç' })).toBeInTheDocument();
    // Issuing and the figures stay with the certificate roles
    expect(screen.queryByRole('button', { name: /Katılımı kapat/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Elle ver' })).not.toBeInTheDocument();
    expect(certificatesApi.summary).not.toHaveBeenCalled();
    expect(certificatesApi.attendance).not.toHaveBeenCalled();
  });

  it('keeps the rule and the template for an editor core lets bind but not read the figures', async () => {
    // core #456: every editor of the Event binds its template; the figures stay with the roles
    signInAs(['/UYELER/ORGANIZASYON/GECEKODU']);
    (eventsApi.get as jest.Mock).mockResolvedValue({
      ...workspaceEvent,
      viewer: { via: 'owner', can: { 'event.update': true, 'certificate.template.assign': true } },
    });
    (certificatesApi.summary as jest.Mock).mockRejectedValue(new ProblemError(403, 'Forbidden'));
    (certificatesApi.attendance as jest.Mock).mockRejectedValue(new ProblemError(403, 'Forbidden'));
    (certificatesApi.eventTemplate as jest.Mock).mockResolvedValue({
      resolution: {
        source: 'ownerTeam',
        template: {
          id: 't-team',
          name: 'GECEKODU sertifikası',
          ownerTeam: 'GECEKODU',
          system: false,
        },
        version: { version: 2 },
      },
      eventTemplate: null,
      choices: [],
    });
    await renderEventTab(<EventCertificatesPage />, '/events/e1/certificates');

    expect(await screen.findByRole('heading', { name: 'Kural ve şablon' })).toBeInTheDocument();
    expect(await screen.findByText('GECEKODU ekip şablonu · v2')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ekip şablonlarından seç' })).toBeInTheDocument();
    expect(screen.queryByText('Sertifika bilgileri yüklenemedi')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Katılımı kapat/ })).not.toBeInTheDocument();
  });

  it('shows a DK member the figures and the list, with nothing to bind, issue or revoke', async () => {
    // core gives a Privileged reader the summary and the attendance (200), no write
    signInAs(['/UYELER/DK']);
    const resolution = {
      source: 'ownerTeam',
      template: {
        id: 't-team',
        name: 'GECEKODU sertifikası',
        ownerTeam: 'GECEKODU',
        system: false,
      },
      version: { version: 2 },
    };
    (certificatesApi.summary as jest.Mock).mockResolvedValue({
      eventId: 'e1',
      eligibleCount: 2,
      issuedCount: 1,
      revokedCount: 0,
      queuedCount: 0,
      failedCount: 0,
      countedTotal: 1,
      effectiveMin: 1,
      belowCount: 0,
      resolution,
    });
    (certificatesApi.attendance as jest.Mock).mockResolvedValue({
      countedTotal: 1,
      effectiveMin: 1,
      rule: 'once',
      required: [],
      rows: [
        {
          ticketId: 't1',
          name: 'Ada Lovelace',
          ticketType: 'GUEST',
          attended: 1,
          missingRequired: [],
          status: 'issued',
          certificate: {
            serial: '5E1A9102C0FFEE7B3D44A1F09C2E6B71',
            issuedAt: '2026-12-01T10:00:00Z',
            mail: { status: 'failed', attempts: 3, updatedAt: '2026-12-01T10:05:00Z' },
          },
        },
        {
          ticketId: 't2',
          name: 'Grace Hopper',
          ticketType: 'GUEST',
          attended: 1,
          missingRequired: [],
          status: 'eligible',
          certificate: null,
        },
      ],
    });
    (certificatesApi.eventTemplate as jest.Mock).mockResolvedValue({
      resolution,
      eventTemplate: null,
      choices: [],
    });
    // core gives DK the issued list too (certificate.read): one active, one revoked
    (certificatesApi.listIssued as jest.Mock).mockResolvedValue([
      {
        id: 'c1',
        eventId: 'e1',
        ticketId: 't1',
        serial: '5E1A9102C0FFEE7B3D44A1F09C2E6B71',
        recipientName: 'Ada Lovelace',
        recipientEmail: 'ada@example.com',
        eventName: 'GeceKodu',
        ownerTeam: 'GECEKODU',
        verifyUrl: 'https://yildizskylab.com/sertifika/5E1A9102C0FFEE7B3D44A1F09C2E6B71',
        templateSource: 'ownerTeam',
        issuedAt: '2026-12-01T10:00:00Z',
        mail: { status: 'failed', attempts: 3, updatedAt: '2026-12-01T10:05:00Z' },
      },
      {
        id: 'c2',
        eventId: 'e1',
        ticketId: 't3',
        serial: '7B3D44A1F09C2E6B715E1A9102C0FFEE',
        recipientName: 'Alan Turing',
        recipientEmail: 'alan@example.com',
        eventName: 'GeceKodu',
        ownerTeam: 'GECEKODU',
        verifyUrl: 'https://yildizskylab.com/sertifika/7B3D44A1F09C2E6B715E1A9102C0FFEE',
        templateSource: 'ownerTeam',
        issuedAt: '2026-11-01T10:00:00Z',
        revokedAt: '2026-11-02T10:00:00Z',
      },
    ]);
    await renderEventTab(<EventCertificatesPage />, '/events/e1/certificates');
    expect((await screen.findAllByText('Ada Lovelace')).length).toBeGreaterThan(0);
    expect(screen.getAllByText('Grace Hopper').length).toBeGreaterThan(0);
    expect(await screen.findByText('GECEKODU ekip şablonu · v2')).toBeInTheDocument();
    for (const name of [
      'Elle ver',
      'İptal et',
      'Yeniden gönder',
      'Etkinliğe özel şablon oluştur',
      'Ekip şablonlarından seç',
    ]) {
      expect(screen.queryByRole('button', { name })).not.toBeInTheDocument();
    }
    expect(screen.queryByRole('button', { name: /Katılımı kapat/ })).not.toBeInTheDocument();
    // The issued rows' menus open the check page only: no revoke, resend or reissue
    for (const name of ['Ada Lovelace', 'Alan Turing']) {
      const menus = screen.getAllByRole('button', { name: `${name}: eylemler` });
      await userEvent.click(menus[menus.length - 1]);
      expect(
        await screen.findByRole('menuitem', { name: 'Doğrulama sayfası' }),
      ).toBeInTheDocument();
      for (const item of ['İptal et', 'Postayı yeniden gönder', 'Yeniden ver']) {
        expect(screen.queryByRole('menuitem', { name: item })).not.toBeInTheDocument();
      }
      await userEvent.keyboard('{Escape}');
    }
  });
});
