import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import NewEventPage from '@/app/(authorized)/(panel)/events/new/page';
import { emptyEventForm } from '@/components/scheduling/EventEditor';
import { capabilitiesApi } from '@/lib/api/capabilities';
import { eventsApi, type CoreEvent } from '@/lib/api/events';
import { teamsApi } from '@/lib/api/teams';
import { EVENT_DRAFT_PREFIX } from '@/lib/event-draft';
import { emptyApplySlot } from '@/lib/event-forms';
import { saveEventWithSeason } from '@/lib/scheduling/save-event';

const mockPush = jest.fn();
let mockSearchParams = new URLSearchParams();

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: mockPush, replace: jest.fn() }),
  useSearchParams: () => mockSearchParams,
}));

let mockGroups = ['/UYELER/YK'];
let mockPerson = 'u1';
jest.mock('@/context/AuthContext', () => ({
  useAuth: () => ({ user: { id: mockPerson, groups: mockGroups, roles: [] } }),
}));
// core's capabilities: unread (the group rule) unless a test answers them
jest.mock('@/lib/api/capabilities', () => ({
  capabilitiesApi: { get: jest.fn() },
}));

jest.mock('@/lib/api/skyforms', () => ({
  ...jest.requireActual('@/lib/api/skyforms'),
  readFormTitle: jest.fn(async () => 'Gecekodu başvuru'),
}));
jest.mock('@/lib/api/teams', () => ({
  teamsApi: { ownerTeams: jest.fn().mockResolvedValue([{ team: 'GECEKODU' }, { team: 'WEBLAB' }]) },
}));
jest.mock('@/lib/api/map-regions', () => ({
  mapRegionsApi: { list: jest.fn().mockResolvedValue([]) },
  readyMapRegions: (rows: unknown[]) => rows,
}));
jest.mock('@/lib/api/events', () => ({
  eventsApi: {
    list: jest.fn().mockResolvedValue([]),
    places: jest.fn().mockResolvedValue([]),
    copy: jest.fn(),
    listCompetitions: jest.fn().mockResolvedValue([]),
  },
}));

// A test may hold core's capabilities back (loading), then let them in
type EventCreate = ReturnType<typeof import('@/lib/use-event-create').useEventCreate>;
let mockEventCreate: EventCreate | null = null;
jest.mock('@/lib/use-event-create', () => {
  const actual = jest.requireActual('@/lib/use-event-create');
  return {
    useEventCreate: (groups: string[]) => mockEventCreate ?? actual.useEventCreate(groups),
  };
});

jest.mock('@/lib/scheduling/save-event', () => ({
  ...jest.requireActual('@/lib/scheduling/save-event'),
  saveEventWithSeason: jest.fn(),
}));

const save = saveEventWithSeason as jest.Mock;

describe('Yeni etkinlik', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockEventCreate = null;
    mockGroups = ['/UYELER/YK'];
    mockPerson = 'u1';
    (capabilitiesApi.get as jest.Mock).mockRejectedValue(new Error('unread'));
    (teamsApi.ownerTeams as jest.Mock).mockResolvedValue([
      { team: 'GECEKODU' },
      { team: 'WEBLAB' },
    ]);
    mockSearchParams = new URLSearchParams();
    sessionStorage.clear();
  });

  it('starts empty for the next person in the same tab, and keeps the first one’s draft', async () => {
    const pointer = userEvent.setup();
    // Left by a panel from before drafts had an owner
    sessionStorage.setItem(`${EVENT_DRAFT_PREFIX}:new`, '{"name":"Sahipsiz"}');
    const first = render(<NewEventPage />);
    expect(await screen.findByLabelText('Ad')).toHaveValue('');
    await pointer.type(screen.getByLabelText('Ad'), 'Gece');
    first.unmount();

    mockPerson = 'u2';
    const second = render(<NewEventPage />);
    expect(await screen.findByLabelText('Ad')).toHaveValue('');
    second.unmount();

    mockPerson = 'u1';
    render(<NewEventPage />);
    expect(await screen.findByLabelText('Ad')).toHaveValue('Gece');
    expect(sessionStorage.getItem(`${EVENT_DRAFT_PREFIX}:new`)).toBeNull();
  });

  it('asks for five fields only: name, team, start, end and place', async () => {
    render(<NewEventPage />);
    const create = await screen.findByRole('button', { name: 'Oluştur' });
    const form = create.closest('form') as HTMLElement;
    expect(within(form).getByLabelText('Ad')).toBeInTheDocument();
    expect(within(form).getByLabelText('Sahip ekip')).toBeInTheDocument();
    expect(within(form).getByLabelText('Başlangıç')).toBeInTheDocument();
    expect(within(form).getByLabelText('Bitiş')).toBeInTheDocument();
    expect(within(form).getByLabelText('Konum')).toBeInTheDocument();
    // Nothing else: the long form's sections, the address and the description are gone
    expect(form.querySelectorAll('input:not([type=hidden]), select, textarea')).toHaveLength(5);
    expect(screen.queryByRole('navigation', { name: 'Bölümler' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Açıklama')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Açık adres')).not.toBeInTheDocument();
    expect(screen.queryByText('Kapı görevlileri')).not.toBeInTheDocument();
    expect(
      screen.getByText(
        'Taslak olarak açılır. Kayıt, bilet ve öteki ayarlar etkinliğin sayfasında.',
      ),
    ).toBeInTheDocument();
  });

  it('offers every Team core names as an owner, by its Turkish name, the code as the value', async () => {
    (teamsApi.ownerTeams as jest.Mock).mockResolvedValue([
      { team: 'BIZBIZE', path: '/UYELER/ORGANIZASYON/BIZBIZE', displayName: { tr: 'Bizbize' } },
      {
        team: 'TEKNIK-GEZI',
        path: '/UYELER/ORGANIZASYON/BIZBIZE/TEKNIK-GEZI',
        displayName: { tr: 'Teknik Gezi' },
      },
      { team: 'WEBLAB', path: '/UYELER/ARGE/WEBLAB', displayName: { tr: '' } },
    ]);
    render(<NewEventPage />);
    const owner = await screen.findByLabelText('Sahip ekip');
    await waitFor(() =>
      expect(within(owner).getByRole('option', { name: 'BIZBIZE · Bizbize' })).toHaveValue(
        'BIZBIZE',
      ),
    );
    expect(within(owner).getByRole('option', { name: 'TEKNIK-GEZI · Teknik Gezi' })).toHaveValue(
      'TEKNIK-GEZI',
    );
    // A Team without a Turkish name shows its code
    expect(within(owner).getByRole('option', { name: 'WEBLAB' })).toHaveValue('WEBLAB');
    expect(
      within(owner)
        .getAllByRole('option')
        .map((option) => option.textContent),
    ).toEqual(['Yok', 'BIZBIZE · Bizbize', 'TEKNIK-GEZI · Teknik Gezi', 'WEBLAB']);
  });

  it('creates the draft from the five fields and opens its page', async () => {
    save.mockResolvedValueOnce('e-new');
    const user = userEvent.setup();
    render(<NewEventPage />);
    await user.type(await screen.findByLabelText('Ad'), 'Gece Kodu 2026');
    await user.selectOptions(screen.getByLabelText('Sahip ekip'), 'GECEKODU');
    await user.type(screen.getByLabelText('Konum'), 'YTÜ Davutpaşa');
    await user.click(screen.getByRole('button', { name: 'Oluştur' }));

    await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/events/e-new'));
    expect(save).toHaveBeenCalledTimes(1);
    const [sent, existingId] = save.mock.calls[0];
    expect(existingId).toBeUndefined();
    expect(sent).toEqual(
      expect.objectContaining({
        name: 'Gece Kodu 2026',
        ownerTeam: 'GECEKODU',
        location: 'YTÜ Davutpaşa',
        // Nothing to finish after the create: no season, no gallery
        seasonId: '',
        imageIds: [],
        coverImageId: '',
      }),
    );
    expect(await screen.findByText('Etkinlik oluşturuldu')).toBeInTheDocument();
    expect(sessionStorage.getItem(`${EVENT_DRAFT_PREFIX}:@u1:new`)).toBeNull();
  });

  it('says what is missing and sends nothing', async () => {
    const user = userEvent.setup();
    render(<NewEventPage />);
    await user.type(await screen.findByLabelText('Ad'), 'Gece Kodu 2026');
    await user.click(screen.getByRole('button', { name: 'Oluştur' }));
    const form = screen.getByRole('button', { name: 'Oluştur' }).closest('form') as HTMLElement;
    expect(await within(form).findByRole('alert')).toHaveTextContent('Konum gerekli.');
    expect(save).not.toHaveBeenCalled();
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('keeps the form when core refuses, and creates once on the next try', async () => {
    save.mockRejectedValueOnce(new Error('down')).mockResolvedValueOnce('e-new');
    const user = userEvent.setup();
    render(<NewEventPage />);
    await user.type(await screen.findByLabelText('Ad'), 'Gece');
    await user.type(screen.getByLabelText('Konum'), 'YTÜ');
    await user.click(screen.getByRole('button', { name: 'Oluştur' }));
    const form = screen.getByRole('button', { name: 'Oluştur' }).closest('form') as HTMLElement;
    expect(await within(form).findByRole('alert')).toHaveTextContent('Oluşturulamadı');
    expect(screen.getByLabelText('Ad')).toHaveValue('Gece');

    await user.click(screen.getByRole('button', { name: 'Oluştur' }));
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/events/e-new'));
    // Each try is a create: the first made no Event
    expect(save.mock.calls.map((call) => call[1])).toEqual([undefined, undefined]);
  });

  it('takes only the five fields from a draft of the long form', async () => {
    sessionStorage.setItem(
      `${EVENT_DRAFT_PREFIX}:@u1:new`,
      JSON.stringify({
        ...emptyEventForm(''),
        name: 'Gecekodu',
        location: 'YTÜ',
        description: 'Uzun açıklama',
        capacity: 40,
        seasonId: 's1',
        imageIds: ['g1', 'g2'],
        coverImageId: 'c1',
        externalRegistrationUrl: 'not a link',
        reservedId: '11111111-1111-4111-8111-111111111111',
      }),
    );
    save.mockResolvedValueOnce('e-new');
    const user = userEvent.setup();
    render(<NewEventPage />);
    expect(await screen.findByLabelText('Ad')).toHaveValue('Gecekodu');
    await user.click(screen.getByRole('button', { name: 'Oluştur' }));

    await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/events/e-new'));
    const [sent] = save.mock.calls[0];
    expect(sent).toEqual(
      expect.objectContaining({
        name: 'Gecekodu',
        location: 'YTÜ',
        description: '',
        capacity: 0,
        seasonId: '',
        imageIds: [],
        coverImageId: '',
        externalRegistrationUrl: '',
        reservedId: '11111111-1111-4111-8111-111111111111',
      }),
    );
  });

  it('asks by name, then keeps a form made in Skyforms for this Event (the formUrl return)', async () => {
    mockSearchParams = new URLSearchParams({
      formUrl: 'https://forms.yildizskylab.com/11111111-1111-4111-8111-111111111111',
    });
    save.mockResolvedValueOnce('e-new');
    const user = userEvent.setup();
    render(<NewEventPage />);
    const question = await screen.findByRole('alertdialog', {
      name: 'Başvuru formu bağlansın mı?',
    });
    expect(within(question).getByText('Gelen form: Gecekodu başvuru')).toBeInTheDocument();
    expect(screen.queryByText(/Bağlı form/)).not.toBeInTheDocument();
    await user.click(within(question).getByRole('button', { name: 'Formu bağla' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    await user.type(await screen.findByLabelText('Ad'), 'Gece');
    await user.type(screen.getByLabelText('Konum'), 'YTÜ');
    await user.click(screen.getByRole('button', { name: 'Oluştur' }));

    expect(
      screen.getByText(
        'Bağlı form: https://forms.yildizskylab.com/11111111-1111-4111-8111-111111111111',
      ),
    ).toBeInTheDocument();
    await waitFor(() => expect(save).toHaveBeenCalled());
    expect(save.mock.calls[0][0].formSlots[0]).toEqual(
      expect.objectContaining({
        url: 'https://forms.yildizskylab.com/11111111-1111-4111-8111-111111111111',
        mode: 'skyforms',
      }),
    );
  });

  it("takes no form from another site's address, and says so", async () => {
    mockSearchParams = new URLSearchParams({ formUrl: 'https://evil.example/basvuru' });
    window.history.replaceState(null, '', `/events/new?${mockSearchParams}`);
    render(<NewEventPage />);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Bağlantıdaki adres bir Skyforms formu değil; form bağlanmadı.',
    );
    expect(screen.queryByText(/Bağlı form/)).not.toBeInTheDocument();
    expect(window.location.search).toBe('');
  });

  it('asks before a returned form takes the place of the draft’s', async () => {
    const KEPT = 'https://forms.yildizskylab.com/22222222-2222-4222-8222-222222222222';
    const BROUGHT = 'https://forms.yildizskylab.com/11111111-1111-4111-8111-111111111111';
    sessionStorage.setItem(
      `${EVENT_DRAFT_PREFIX}:@u1:new`,
      JSON.stringify({
        ...emptyEventForm(''),
        name: 'Gece',
        formSlots: [{ ...emptyApplySlot(), url: KEPT, mode: 'skyforms' }],
      }),
    );
    mockSearchParams = new URLSearchParams({ formUrl: BROUGHT });
    const user = userEvent.setup();
    render(<NewEventPage />);

    const question = await screen.findByRole('alertdialog', { name: 'Başvuru formu değişsin mi?' });
    expect(screen.getByText(`Bağlı form: ${KEPT}`)).toBeInTheDocument();
    await user.click(within(question).getByRole('button', { name: 'Formu değiştir' }));
    expect(await screen.findByText(`Bağlı form: ${BROUGHT}`)).toBeInTheDocument();
    expect(screen.getByLabelText('Ad')).toHaveValue('Gece');
  });

  it('takes an older draft’s address and point off when the place is renamed', async () => {
    sessionStorage.setItem(
      `${EVENT_DRAFT_PREFIX}:@u1:new`,
      JSON.stringify({
        ...emptyEventForm(''),
        name: 'Gece',
        location: 'YTÜ',
        locationAddress: 'Davutpaşa Cd. No:127',
        locationLat: 41.02,
        locationLng: 28.89,
      }),
    );
    save.mockResolvedValueOnce('e-new');
    const user = userEvent.setup();
    render(<NewEventPage />);
    const place = await screen.findByLabelText('Konum');
    await user.clear(place);
    await user.type(place, 'Oditoryum');
    await user.click(screen.getByRole('button', { name: 'Oluştur' }));

    await waitFor(() => expect(save).toHaveBeenCalled());
    const [sent] = save.mock.calls[0];
    expect(sent).toEqual(expect.objectContaining({ location: 'Oditoryum', locationAddress: '' }));
    expect(sent.locationLat ?? null).toBeNull();
    expect(sent.locationLng ?? null).toBeNull();
  });

  it('asks before Vazgeç drops typed work', async () => {
    const user = userEvent.setup();
    render(<NewEventPage />);
    await user.click(await screen.findByRole('button', { name: 'Vazgeç' }));
    // Nothing typed: no question
    expect(mockPush).toHaveBeenCalledWith('/events');
    mockPush.mockClear();

    await user.type(screen.getByLabelText('Ad'), 'Gece');
    await user.click(screen.getByRole('button', { name: 'Vazgeç' }));
    expect(
      await screen.findByRole('alertdialog', { name: 'Kaydedilmemiş değişiklikler silinsin mi?' }),
    ).toBeInTheDocument();
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('drops the kept draft with "Değişiklikleri sil": the page opens empty again', async () => {
    const user = userEvent.setup();
    const { unmount } = render(<NewEventPage />);
    await user.type(await screen.findByLabelText('Ad'), 'Gece');
    expect(sessionStorage.getItem(`${EVENT_DRAFT_PREFIX}:@u1:new`)).toContain('Gece');
    await user.click(screen.getByRole('button', { name: 'Vazgeç' }));
    const ask = await screen.findByRole('alertdialog', {
      name: 'Kaydedilmemiş değişiklikler silinsin mi?',
    });
    await user.click(within(ask).getByRole('button', { name: 'Değişiklikleri sil' }));
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/events'));
    expect(sessionStorage.getItem(`${EVENT_DRAFT_PREFIX}:@u1:new`)).toBeNull();
    unmount();

    render(<NewEventPage />);
    expect(await screen.findByLabelText('Ad')).toHaveValue('');
  });

  it('waits for core’s capabilities: a YK member who leads a team opens a clean form, no owner', async () => {
    mockEventCreate = {
      canCreate: true,
      privilegedWriter: false,
      leaderTeams: ['WEBLAB'],
      ready: false,
    };
    const { rerender } = render(<NewEventPage />);
    mockEventCreate = { ...mockEventCreate, privilegedWriter: true, ready: true };
    rerender(<NewEventPage />);
    expect(await screen.findByRole('button', { name: 'Oluştur' })).toBeInTheDocument();
    expect(
      JSON.parse(sessionStorage.getItem(`${EVENT_DRAFT_PREFIX}:@u1:new`) ?? '{}').ownerTeam,
    ).toBe('');
  });

  it('locks the team for a leader of one team', async () => {
    mockGroups = ['/UYELER/ORGANIZASYON/GECEKODU/LIDERLER', '/UYELER/ORGANIZASYON/GECEKODU'];
    render(<NewEventPage />);
    const team = await screen.findByLabelText('Sahip ekip');
    await waitFor(() => expect(team).toHaveValue('GECEKODU'));
    expect(team).toBeDisabled();
  });

  describe('Önceki etkinlikten kopyala', () => {
    const past: CoreEvent = {
      id: 'p',
      name: 'Eski Kodu',
      description: '',
      location: 'YTÜ',
      ownerTeam: 'GECEKODU',
      capacity: 0,
      active: false,
      ranked: false,
      status: 'published',
      startDate: '2020-10-01T10:00:00+03:00',
      createdAt: '',
      updatedAt: '',
    };
    const other: CoreEvent = { ...past, id: 'o', name: 'Başka Ekip', ownerTeam: 'WEBLAB' };

    beforeEach(() => {
      mockGroups = ['/UYELER/ORGANIZASYON/GECEKODU/LIDERLER', '/UYELER/ORGANIZASYON/GECEKODU'];
      (capabilitiesApi.get as jest.Mock).mockResolvedValue({
        can: { 'event.create': true },
        teams: [{ team: 'GECEKODU', levels: ['LEADER'], can: { 'event.create': true } }],
        otherTeams: { can: {} },
        noOwnerTeam: { can: {} },
      });
      (eventsApi.list as jest.Mock).mockResolvedValue([past, other]);
    });

    it('picks an earlier Event the reader may copy and copies it like the list does', async () => {
      (eventsApi.copy as jest.Mock).mockResolvedValue({
        event: { ...past, id: 'c1', status: 'draft' },
        skipped: [],
      });
      const user = userEvent.setup();
      render(<NewEventPage />);
      await user.click(await screen.findByRole('button', { name: 'Önceki etkinlikten kopyala' }));
      const drawer = await screen.findByRole('dialog', { name: 'Önceki etkinlikten kopyala' });
      expect(eventsApi.list).toHaveBeenCalledWith(undefined, undefined, { drafts: true });
      const pick = await within(drawer).findByRole('button', { name: 'Eski Kodu' });
      // Another team's Event the reader may not copy is not offered
      expect(within(drawer).queryByRole('button', { name: 'Başka Ekip' })).not.toBeInTheDocument();
      await user.click(pick);

      const dialog = await screen.findByRole('dialog', { name: 'Etkinliği kopyala' });
      await user.click(within(dialog).getByRole('button', { name: 'Kopyala' }));
      expect(eventsApi.copy).toHaveBeenCalledWith(
        'p',
        expect.objectContaining({ name: 'Eski Kodu (kopya)' }),
      );
      await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/events/c1'));
      expect(save).not.toHaveBeenCalled();
    });

    it('copies without creating the half-typed new Event too', async () => {
      (eventsApi.copy as jest.Mock).mockResolvedValue({
        event: { ...past, id: 'c1', status: 'draft' },
        skipped: [],
      });
      const user = userEvent.setup();
      render(<NewEventPage />);
      await user.type(await screen.findByLabelText('Ad'), 'Gece');
      await user.type(screen.getByLabelText('Konum'), 'YTÜ');
      await user.click(screen.getByRole('button', { name: 'Önceki etkinlikten kopyala' }));
      const drawer = await screen.findByRole('dialog', { name: 'Önceki etkinlikten kopyala' });
      await user.click(await within(drawer).findByRole('button', { name: 'Eski Kodu' }));
      const dialog = await screen.findByRole('dialog', { name: 'Etkinliği kopyala' });
      await user.click(within(dialog).getByRole('button', { name: 'Kopyala' }));
      await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/events/c1'));
      expect(eventsApi.copy).toHaveBeenCalledTimes(1);
      expect(save).not.toHaveBeenCalled();
    });
  });
});
