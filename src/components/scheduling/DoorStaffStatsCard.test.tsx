import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { ProblemError } from '@/lib/api/core';
import type { DoorStaffRow, DoorStaffStats } from '@/lib/api/door-staff';
import { DoorStaffStatsCard } from './DoorStaffStatsCard';

const mockStats = jest.fn();
const mockDownload = jest.fn();
jest.mock('@/lib/api/door-staff', () => ({
  doorStaffApi: { stats: (...args: unknown[]) => mockStats(...args) },
}));
jest.mock('@/lib/api/exports', () => ({
  exportsApi: { download: (...args: unknown[]) => mockDownload(...args) },
}));
jest.mock('@/lib/ui/use-notify', () => ({ useNotify: () => ({ success: jest.fn() }) }));
// The chart library draws nothing in jsdom; a stand-in names each chart and its rows
jest.mock('@skylab-kulubu/skylcn-ui/charts', () => ({
  BarChart: ({ title, data }: { title: string; data: unknown[] }) => (
    <figure aria-label={title} data-rows={JSON.stringify(data)}>
      {data.length}
    </figure>
  ),
}));

function row(over: Partial<DoorStaffRow>): DoorStaffRow {
  return {
    userId: 'u1',
    name: 'Elif Kaya',
    people: { scan: 58, desk: 4, walkIn: 12, total: 74 },
    entries: { scan: 60, desk: 4, walkIn: 12, total: 76 },
    checkIns: { scan: 0, desk: 3, total: 3 },
    walkIns: 12,
    undone: 1,
    undid: 0,
    firstAt: '2026-11-27T13:02:00Z',
    lastAt: '2026-11-27T18:40:00Z',
    hours: [
      { hour: '2026-11-27T16:00:00Z', count: 31 },
      { hour: '2026-11-27T17:00:00Z', count: 20 },
    ],
    ...over,
  };
}

const all: DoorStaffStats = {
  scope: 'all',
  staff: [
    row({}),
    row({
      userId: 'u2',
      name: 'Mert Demir',
      people: { scan: 60, desk: 2, walkIn: 18, total: 80 },
      entries: { scan: 36, desk: 0, walkIn: 16, total: 52 },
      walkIns: 16,
      undone: 0,
      checkIns: { scan: 0, desk: 0, total: 0 },
    }),
  ],
  others: { selfEntries: 20, selfCheckIns: 0, unattributedEntries: 0, unattributedCheckIns: 140 },
};

beforeEach(() => {
  mockStats.mockReset();
  mockDownload.mockReset().mockResolvedValue('artlab-kapi-gorevlileri.xlsx');
  window.localStorage.clear();
});

describe('DoorStaffStatsCard', () => {
  it('shows every door staff with their counts, the totals, the others and the download', async () => {
    mockStats.mockResolvedValue(all);
    render(<DoorStaffStatsCard eventId="e1" eventName="ARTLAB" canExport />);
    expect(
      await screen.findByRole('region', { name: 'Kim kaç kişi kaydetti' }),
    ).toBeInTheDocument();
    expect(await screen.findByText('Elif Kaya')).toBeInTheDocument();
    expect(screen.getByText('Mert Demir')).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: /Kişi/ })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: /Yoklama/ })).toBeInTheDocument();
    // Core's people, most first (Mert before Elif); the totals over the rows
    const names = screen.getAllByRole('row').map((r) => r.textContent ?? '');
    expect(names.findIndex((t) => t.includes('Elif Kaya'))).toBeGreaterThan(
      names.findIndex((t) => t.includes('Mert Demir')),
    );
    expect(screen.getAllByText('154').length).toBeGreaterThan(0);
    expect(screen.getAllByText('28').length).toBeGreaterThan(0);
    expect(screen.getByRole('figure', { name: 'Görevli başına' })).toHaveTextContent('2');
    expect(
      screen.getByText(/Katılımcının kendi okuttuğu oturum QR’ı: 20 alana giriş/),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Yazanı bilinmeyen: 0 alana giriş, 140 oturum yoklaması/),
    ).toBeInTheDocument();
    expect(screen.queryByText(/@/)).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'İndir' }));
    await waitFor(() =>
      expect(mockDownload).toHaveBeenCalledWith('e1', 'ARTLAB', {
        report: 'door_staff',
        format: 'xlsx',
      }),
    );
  });

  it('shows the door staff their own row, without the others or a download', async () => {
    mockStats.mockResolvedValue({ scope: 'self', staff: [row({})], others: null });
    render(<DoorStaffStatsCard eventId="e1" eventName="ARTLAB" canExport={false} />);
    expect(await screen.findByRole('region', { name: 'Kapıdaki işlemlerin' })).toBeInTheDocument();
    expect(await screen.findByText('Elif Kaya')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'İndir' })).toBeNull();
    expect(screen.queryByText(/Yazanı bilinmeyen/)).toBeNull();
  });

  it('says so when the door wrote nothing yet, and hides itself when core refuses', async () => {
    mockStats.mockResolvedValueOnce({ scope: 'all', staff: [], others: null });
    const { unmount } = render(<DoorStaffStatsCard eventId="e1" eventName="ARTLAB" canExport />);
    expect(await screen.findByText('Kapıda henüz kayıt yok.')).toBeInTheDocument();
    unmount();
    mockStats.mockRejectedValueOnce(new ProblemError(403, 'Forbidden'));
    const refused = render(<DoorStaffStatsCard eventId="e1" eventName="ARTLAB" canExport />);
    await waitFor(() => expect(mockStats).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(refused.container).toBeEmptyDOMElement());
    refused.unmount();
    // A core without the counts yet: no card, not an error
    mockStats.mockRejectedValueOnce(new ProblemError(404, 'Not Found'));
    const older = render(<DoorStaffStatsCard eventId="e1" eventName="ARTLAB" canExport />);
    await waitFor(() => expect(mockStats).toHaveBeenCalledTimes(3));
    await waitFor(() => expect(older.container).toBeEmptyDOMElement());
    expect(screen.queryByText('Kapı sayıları okunamadı.')).toBeNull();
  });

  it('charts core’s people, not marks: each bar adds up to the row’s Kişi', async () => {
    mockStats.mockResolvedValue({
      ...all,
      staff: [
        row({}),
        // per-session mode: 5 people scanned (each with its check-in), 2 walk-ins with no entry
        row({
          userId: 'u3',
          name: 'Zeynep Arslan',
          people: { scan: 5, desk: 0, walkIn: 2, total: 7 },
          entries: { scan: 5, desk: 0, walkIn: 0, total: 5 },
          checkIns: { scan: 5, desk: 0, total: 5 },
          walkIns: 2,
        }),
        // only took check-ins at a session: no one let in, no bar
        row({
          userId: 'u4',
          name: 'Can Öztürk',
          people: { scan: 0, desk: 0, walkIn: 0, total: 0 },
          entries: { scan: 0, desk: 0, walkIn: 0, total: 0 },
          checkIns: { scan: 0, desk: 4, total: 4 },
          walkIns: 0,
        }),
      ],
    });
    render(<DoorStaffStatsCard eventId="e1" eventName="ARTLAB" canExport />);
    const chart = await screen.findByRole('figure', { name: 'Görevli başına' });
    const rows = JSON.parse(chart.getAttribute('data-rows') ?? '[]') as Record<string, unknown>[];
    expect(rows).toEqual([
      { name: 'Elif Kaya', scan: 58, desk: 4, walkIn: 12 },
      { name: 'Zeynep Arslan', scan: 5, desk: 0, walkIn: 2 },
    ]);
  });

  it('offers a retry when the counts cannot be read', async () => {
    mockStats.mockRejectedValueOnce(new ProblemError(500, 'Internal')).mockResolvedValueOnce(all);
    render(<DoorStaffStatsCard eventId="e1" eventName="ARTLAB" canExport />);
    await userEvent.click(await screen.findByRole('button', { name: 'Tekrar dene' }));
    expect(await screen.findByText('Elif Kaya')).toBeInTheDocument();
  });
});
