// Fixtures for the Team notices' tests (core docs/team-workspace.md, "Notices").
import type { TeamNotice } from '@/lib/api/workspace-notices';

export function notice(over: Partial<TeamNotice> = {}): TeamNotice {
  return {
    id: 'n1',
    teamId: 'airlab',
    body: "Bu hafta toplantı **Zoom**'da.",
    pinnedUntil: null,
    pinned: false,
    scope: [],
    author: { userId: 'l1', firstName: 'Ayşe', lastName: 'Kaya' },
    createdAt: '2026-12-01T09:00:00Z',
    updatedAt: '2026-12-01T09:00:00Z',
    archivedAt: null,
    can: { edit: false },
    ...over,
  };
}
