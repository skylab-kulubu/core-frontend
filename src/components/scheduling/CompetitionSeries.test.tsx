import { Button } from '@skylab-kulubu/skylcn-ui';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { CompetitionBoard } from '@/components/scheduling/CompetitionBoard';
import { attachEffect } from '@/components/scheduling/CompetitionSeries';
import { ProblemError } from '@/lib/api/core';
import { competitionsApi, type Competition } from '@/lib/api/competitions';
import { seriesApi } from '@/lib/api/series';
import { teamsApi } from '@/lib/api/teams';
import { seriesFixture } from '@/test/series';
import { pickCommand } from '@/test/competition-menu';

jest.mock('@/lib/api/competition-awards', () => ({
  ...jest.requireActual('@/lib/api/competition-awards'),
  awardsApi: {
    list: () => Promise.resolve([]),
    certificates: () => Promise.resolve({ awards: [], batches: [], certificates: [] }),
  },
}));
jest.mock('@/lib/api/competitions', () => ({
  ...jest.requireActual('@/lib/api/competitions'),
  competitionsApi: {
    listByEvent: jest.fn(),
    get: jest.fn(),
    setSeries: jest.fn(),
    entries: jest.fn(),
    entrants: jest.fn(),
    adjustments: jest.fn(),
    history: jest.fn(),
    leaderboard: jest.fn(),
    results: jest.fn(),
  },
}));
jest.mock('@/lib/api/series', () => ({
  seriesApi: { list: jest.fn(), openCompetition: jest.fn() },
}));

jest.mock('@/lib/api/teams', () => ({ teamsApi: { ownerTeams: jest.fn() } }));

const api = competitionsApi as jest.Mocked<typeof competitionsApi>;
const series = seriesApi as jest.Mocked<typeof seriesApi>;

const EVENT = {
  id: 'e1',
  name: 'Hafta 1',
  ownerTeam: 'AGC',
  status: 'published' as const,
  startDate: '2026-10-02T15:00:00Z',
};
const competition = (values: Partial<Competition> = {}): Competition => ({
  id: 'c1',
  eventId: 'e1',
  ownerTeam: 'AGC',
  name: 'Kod yarışı',
  description: '',
  entrantMode: 'individual',
  status: 'closed',
  stages: [],
  createdAt: '',
  updatedAt: '',
  publicResults: true,
  latestResult: { version: 2, publishedAt: '2026-10-03T10:00:00Z' },
  unpublishedChanges: false,
  can: { publish: true, attachSeries: true },
  seriesId: null,
  scorePresets: [],
  ...values,
});
const team = (code: string, path: string) => ({ team: code, path, displayName: { tr: code } });
const agc = seriesFixture();
const lig = seriesFixture({ id: 's2', name: 'Lig' });
const menu = async () => {
  await userEvent.setup().click(await screen.findByRole('button', { name: 'Diğer eylemler' }));
  return screen.findByRole('menu');
};
const board = (props: Partial<React.ComponentProps<typeof CompetitionBoard>> = {}) =>
  render(<CompetitionBoard eventId="e1" canManage seriesEvent={EVENT} {...props} />);

describe('A Competition and its Series', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    window.history.replaceState(null, '', '/events/e1/competition');
    api.listByEvent.mockResolvedValue([competition()]);
    api.leaderboard.mockResolvedValue({
      competitionId: 'c1',
      stageId: 'st1',
      strategy: 'manual',
      rows: [
        {
          rank: null,
          entrantId: 'n1',
          displayName: 'Ada',
          score: null,
          rawScore: null,
          entryId: null,
        },
      ],
    });
    api.entrants.mockResolvedValue([]);
    api.entries.mockResolvedValue([]);
    api.adjustments.mockResolvedValue([]);
    api.history.mockResolvedValue([]);
    api.results.mockResolvedValue([]);
    series.list.mockResolvedValue([agc]);
    (teamsApi.ownerTeams as jest.Mock).mockResolvedValue([
      team('AGC', '/UYELER/AGC'),
      team('AGC-MOBIL', '/UYELER/AGC/AGC-MOBIL'),
      team('WEBLAB', '/UYELER/ARGE/WEBLAB'),
    ]);
  });

  describe('of another Team', () => {
    // YK may attach to every Series (`can.attach`); core takes only the Team's own Events
    const at = (ownerTeam: string | undefined) => ({
      seriesEvent: { ...EVENT, ownerTeam: ownerTeam as string },
    });

    it('is not offered to YK: Yarışma ekle is the main command', async () => {
      api.listByEvent.mockResolvedValue([]);
      board(at('WEBLAB'));
      await waitFor(() => expect(teamsApi.ownerTeams).toHaveBeenCalled());
      const add = await screen.findByRole('button', { name: 'Yarışma ekle' });
      await act(async () => undefined);
      expect(screen.queryByRole('button', { name: 'Seriye bağlı yarışma aç' })).toBeNull();
      const primary = render(
        <Button variant="primary" size="sm">
          Asıl
        </Button>,
      ).getByRole('button', { name: 'Asıl' });
      expect(add.className).toBe(primary.className);
    });

    it('is not offered to put the Competition in either', async () => {
      board(at('WEBLAB'));
      await waitFor(() => expect(teamsApi.ownerTeams).toHaveBeenCalled());
      expect(within(await menu()).queryByRole('menuitem', { name: /[Ss]eri/ })).toBeNull();
    });

    it('is offered to an Event of its Sub-team', async () => {
      board(at('AGC-MOBIL'));
      const items = await menu();
      expect(
        await within(items).findByRole('menuitem', { name: 'Seriye bağla…' }),
      ).toBeInTheDocument();
      expect(
        within(items).getByRole('menuitem', { name: 'Seriye bağlı yarışma aç…' }),
      ).toBeInTheDocument();
    });

    it('is offered to no Event without a Team', async () => {
      board(at(undefined));
      await waitFor(() => expect(series.list).toHaveBeenCalled());
      expect(within(await menu()).queryByRole('menuitem', { name: /[Ss]eri/ })).toBeNull();
      expect(teamsApi.ownerTeams).not.toHaveBeenCalled();
    });

    it('stays on the list of who may not read the Teams (403)', async () => {
      (teamsApi.ownerTeams as jest.Mock).mockRejectedValue(new ProblemError(403, 'Forbidden'));
      board(at('AGC-MOBIL'));
      expect(
        await within(await menu()).findByRole('menuitem', { name: 'Seriye bağla…' }),
      ).toBeInTheDocument();
    });
  });

  it('reads no Teams while every Series is the Event’s own Team’s', async () => {
    board();
    expect(
      await within(await menu()).findByRole('menuitem', { name: 'Seriye bağla…' }),
    ).toBeInTheDocument();
    expect(teamsApi.ownerTeams).not.toHaveBeenCalled();
  });

  it('opens the week’s Competition in the only Series in one step', async () => {
    api.listByEvent.mockResolvedValue([]);
    series.openCompetition.mockResolvedValue(
      competition({
        id: 'c9',
        name: 'Hafta 1',
        status: 'draft',
        seriesId: 's1',
        latestResult: null,
      }),
    );
    const user = userEvent.setup();
    board();
    await user.click(await screen.findByRole('button', { name: 'Seriye bağlı yarışma aç' }));
    const drawer = await screen.findByRole('dialog', { name: 'Seriye bağlı yarışma aç' });
    expect(within(drawer).getByLabelText('Seri')).toHaveValue('s1');
    expect(within(drawer).getByLabelText('Ad')).toHaveValue('Hafta 1');
    await user.click(within(drawer).getByRole('button', { name: 'Yarışmayı aç' }));
    await waitFor(() =>
      expect(series.openCompetition).toHaveBeenCalledWith('s1', { eventId: 'e1', name: 'Hafta 1' }),
    );
    expect(await screen.findByRole('heading', { name: 'Hafta 1' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'AGC' })).toHaveAttribute('href', '/series/s1');
  });

  it('says what a published result does before it is put into a Series', async () => {
    series.list.mockResolvedValue([agc, lig]);
    api.setSeries.mockResolvedValue(competition({ seriesId: 's2' }));
    const user = userEvent.setup();
    board();
    await user.click(within(await menu()).getByRole('menuitem', { name: 'Seriye bağla…' }));
    const drawer = await screen.findByRole('dialog', { name: 'Seriye bağla' });
    await user.click(within(drawer).getByRole('button', { name: 'Bağla' }));
    expect(within(drawer).getByRole('alert')).toHaveTextContent('Seri seç.');
    await user.selectOptions(within(drawer).getByLabelText('Seri'), 's2');
    expect(drawer).toHaveTextContent(
      'İlan edilen son sonuç (sürüm 2) "Lig" tablosuna hemen girer. Yarışmanın puanları ve ilan edilen sonucu değişmez.',
    );
    await user.click(within(drawer).getByRole('button', { name: 'Bağla' }));
    await waitFor(() => expect(api.setSeries).toHaveBeenCalledWith('c1', 's2'));
    expect(await screen.findByRole('link', { name: 'Lig' })).toHaveAttribute('href', '/series/s2');
  });

  it('asks before taking it out, saying the published result leaves the table at once', async () => {
    api.listByEvent.mockResolvedValue([competition({ seriesId: 's1' })]);
    api.setSeries.mockResolvedValue(competition());
    const user = userEvent.setup();
    board();
    const items = await menu();
    // One Series alone: there is no other to move it to
    expect(within(items).queryByRole('menuitem', { name: 'Seriyi değiştir…' })).toBeNull();
    await user.click(within(items).getByRole('menuitem', { name: 'Seriden ayır…' }));
    const ask = await screen.findByRole('alertdialog', {
      name: '"Kod yarışı" "AGC" serisinden ayrılsın mı?',
    });
    expect(ask).toHaveTextContent('İlan edilen sonucu serinin tablosundan hemen çıkar.');
    expect(ask).toHaveTextContent('puanları ve ilan edilen sonucu kalır');
    await user.click(within(ask).getByRole('button', { name: 'Seriden ayır' }));
    await waitFor(() => expect(api.setSeries).toHaveBeenCalledWith('c1', null));
    await waitFor(() => expect(screen.queryByRole('link', { name: 'AGC' })).toBeNull());
  });

  it('says why core refused another team’s Series, and keeps the choice', async () => {
    series.list.mockResolvedValue([agc, lig]);
    api.setSeries.mockRejectedValue(new ProblemError(409, 'x', { code: 'series_owner_mismatch' }));
    const user = userEvent.setup();
    board();
    await user.click(within(await menu()).getByRole('menuitem', { name: 'Seriye bağla…' }));
    const drawer = await screen.findByRole('dialog', { name: 'Seriye bağla' });
    await user.selectOptions(within(drawer).getByLabelText('Seri'), 's2');
    await user.click(within(drawer).getByRole('button', { name: 'Bağla' }));
    expect(await within(drawer).findByRole('alert')).toHaveTextContent(
      'Bu etkinlik serinin ekibinin ya da alt ekiplerinin değil; başka bir seri seç.',
    );
    expect(within(drawer).getByLabelText('Seri')).toHaveValue('s2');
  });

  it('gives a member through the Team setting the Series, not its archive', async () => {
    series.list.mockResolvedValue([seriesFixture({ can: { manage: false, attach: true } })]);
    board();
    const items = await menu();
    expect(
      await within(items).findByRole('menuitem', { name: 'Seriye bağla…' }),
    ).toBeInTheDocument();
    expect(
      within(items).getByRole('menuitem', { name: 'Seriye bağlı yarışma aç…' }),
    ).toBeInTheDocument();
    expect(within(items).queryByRole('menuitem', { name: 'Arşivle…' })).toBeNull();
  });

  it('only says which Series it is in to a reader (DK)', async () => {
    api.listByEvent.mockResolvedValue([
      competition({ seriesId: 's1', can: { publish: false, attachSeries: false } }),
    ]);
    series.list.mockResolvedValue([seriesFixture({ can: { manage: false, attach: false } })]);
    board({ canManage: false });
    expect(await screen.findByRole('link', { name: 'AGC' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Diğer eylemler' }));
    const items = (await screen.findAllByRole('menuitem')).map((item) => item.textContent);
    expect(items).toEqual(['Yenile', 'Geçmiş']);
  });

  it('changes nothing of a cancelled Competition', async () => {
    api.listByEvent.mockResolvedValue([competition({ seriesId: 's1', status: 'cancelled' })]);
    board();
    expect(await screen.findByText('AGC')).toBeInTheDocument();
    expect(within(await menu()).queryByRole('menuitem', { name: /Seriden|Seriyi/ })).toBeNull();
  });

  it('leaves no trace over a core without Series, nor asks it', async () => {
    api.listByEvent.mockResolvedValue([
      competition({ seriesId: undefined, scorePresets: undefined, can: { publish: true } }),
    ]);
    board({ seriesEvent: null });
    expect(within(await menu()).queryByRole('menuitem', { name: /[Ss]eri/ })).toBeNull();
    expect(series.list).not.toHaveBeenCalled();
  });

  it('offers nothing when the routes answer 404, and says any other failure', async () => {
    series.list.mockRejectedValueOnce(new ProblemError(404, 'Not Found'));
    const { unmount } = board();
    expect(within(await menu()).queryByRole('menuitem', { name: /[Ss]eri/ })).toBeNull();
    expect(screen.queryByText(/Seriler/)).toBeNull();
    unmount();
    series.list.mockRejectedValueOnce(new Error('boom'));
    const user = userEvent.setup();
    board();
    expect(await screen.findByText('Seriler yüklenemedi')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Tekrar dene' }));
    expect(
      await within(await menu()).findByRole('menuitem', { name: 'Seriye bağla…' }),
    ).toBeInTheDocument();
  });

  it('offers the Series’ scores in the score cell, which still takes any', async () => {
    api.listByEvent.mockResolvedValue([competition({ seriesId: 's1', scorePresets: [30, 1.255] })]);
    const { container } = board();
    const cell = await screen.findByLabelText('Ada: puan');
    const list = container.querySelector(`datalist[id="${cell.getAttribute('list')}"]`)!;
    expect([...list.querySelectorAll('option')].map((option) => option.value)).toEqual([
      '30',
      // With a comma: the cell does not take "1.255", read two ways
      '1,255',
    ]);
  });

  it('names the Series in the history', async () => {
    api.listByEvent.mockResolvedValue([competition({ seriesId: 's1' })]);
    const entry = (id: string, kind: string, seriesId: string) => ({
      id,
      kind,
      at: '2026-12-01T10:00:00Z',
      actorName: 'Ayşe Örnek',
      data: { seriesId },
    });
    api.history.mockResolvedValue([
      entry('h2', 'series_attached', 's1'),
      entry('h1', 'series_detached', 'okunamayan'),
    ]);
    const user = userEvent.setup();
    board();
    await pickCommand(user, 'Geçmiş');
    expect(await screen.findByText('"AGC" serisine bağlandı')).toBeInTheDocument();
    expect(screen.getByText('Seriden ayrıldı')).toBeInTheDocument();
  });
});

describe('attachEffect', () => {
  const effect = (values: Partial<Competition>, from?: typeof agc, event = {}) =>
    attachEffect(competition(values), lig, from, { ...EVENT, ...event });

  it('is of a later publication while nothing is published', () => {
    expect(effect({ latestResult: null })).toBe(
      'Sonuç ilan edilince "Lig" tablosuna girer. Yarışmanın puanları ve ilan edilen sonucu değişmez.',
    );
  });

  it('says the table it leaves', () => {
    expect(effect({}, agc)).toContain('"AGC" tablosundan hemen çıkar.');
  });

  it('says teams are not added up from one Competition to the next', () => {
    expect(effect({ entrantMode: 'team' })).toContain(
      'Takımlar her yarışmada ayrı satır olur; puanları toplanmaz.',
    );
  });

  it('waits for the Event to be published, and says one without a date is in no period', () => {
    expect(effect({}, undefined, { status: 'draft' })).toContain(
      'İlan edilen son sonuç, etkinlik yayımlanınca "Lig" tablosuna girer.',
    );
    expect(effect({}, undefined, { startDate: undefined })).toContain(
      'Etkinliğin tarihi olmadığı için hiçbir döneme girmez.',
    );
  });
});
