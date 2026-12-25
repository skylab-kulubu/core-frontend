import {
  withTeamCapabilities,
  type EventPermissions,
} from '@/components/scheduling/EventWorkspace';
import { eventStatusActions } from '@/components/scheduling/use-event-status-actions';
import type { CoreEvent } from '@/lib/api/events';

const ALL: EventPermissions = {
  canMutate: true,
  canDelete: true,
  canCompetitors: true,
  canTickets: true,
  canAssign: true,
  canCancelTickets: true,
  canMessage: true,
  canDesk: true,
  canDoor: true,
  canCertificates: true,
  canReadIssuedCertificates: true,
  canIssueCertificate: true,
  canBindCertificate: true,
  canRevokeCertificate: true,
};

describe('withTeamCapabilities', () => {
  it('takes every write from a DK member and keeps what core lets read', () => {
    const reads = new Set(['ticket.read', 'certificate.read']);
    const can = withTeamCapabilities(ALL, 'WEBLAB', (_, key) => reads.has(key), false);
    expect(can).toEqual({
      ...ALL,
      canMutate: false,
      canDelete: false,
      canCompetitors: false,
      canAssign: false,
      canCancelTickets: false,
      canMessage: false,
      canDesk: false,
      canDoor: false,
      canIssueCertificate: false,
      canBindCertificate: false,
      canRevokeCertificate: false,
    });
  });

  it('asks core for the event Owner team and keeps the door open to its staff', () => {
    const asked: string[] = [];
    const can = withTeamCapabilities(
      ALL,
      'WEBLAB',
      (team, key) => {
        asked.push(`${team}:${key}`);
        return key === 'event.update';
      },
      true,
    );
    expect(can.canMutate).toBe(true);
    // Who edits the event cancels its tickets (core docs/ticket-cancellation.md)
    expect(can.canCancelTickets).toBe(true);
    expect(can.canDelete).toBe(false);
    expect(can.canDesk).toBe(true);
    expect(asked.every((row) => row.startsWith('WEBLAB:'))).toBe(true);
  });

  it('follows core where the group rule cannot see: a Leader of the Team above (ticket 12)', () => {
    const none = Object.fromEntries(
      Object.keys(ALL).map((key) => [key, false]),
    ) as EventPermissions;
    expect(withTeamCapabilities(none, 'MOBIL', () => true, false)).toEqual(ALL);
  });

  it('passes each group rule as the stand-in when core cannot be read', () => {
    const some = { ...ALL, canDelete: false, canAssign: false, canRevokeCertificate: false };
    const groupRule = (_team: string, _key: string, rule: boolean) => rule;
    expect(withTeamCapabilities(some, 'WEBLAB', groupRule, false)).toEqual(some);
  });
});

describe('eventStatusActions: delete and archive', () => {
  const now = new Date('2026-12-01T12:00:00+03:00');
  const at = (status: CoreEvent['status'], startDate: string) =>
    eventStatusActions(
      { id: 'e1', name: 'GeceKodu', ownerTeam: 'GECEKODU', status, startDate } as CoreEvent,
      now,
    );

  it('deletes a draft and archives the rest: published, ended or cancelled (ADR 0066)', () => {
    expect(at('draft', '2026-12-10T10:00:00+03:00')).toMatchObject({
      delete: true,
      archive: false,
    });
    for (const offers of [
      at('published', '2026-12-10T10:00:00+03:00'),
      at('published', '2026-10-01T10:00:00+03:00'),
      at('cancelled', '2026-12-10T10:00:00+03:00'),
    ]) {
      expect(offers).toMatchObject({ delete: false, archive: true });
    }
  });
});
