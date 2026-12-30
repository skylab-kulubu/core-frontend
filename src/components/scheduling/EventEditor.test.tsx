import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React, { useState } from 'react';
import {
  EventEditor,
  emptyEventForm,
  FEEDBACK_MODES,
  type EventFormState,
} from '@/components/scheduling/EventEditor';
import { capabilitiesApi } from '@/lib/api/capabilities';
import { ProblemError } from '@/lib/api/core';
import { doorStaffApi } from '@/lib/api/door-staff';
import { identityApi } from '@/lib/api/identity';
import { ticketsApi } from '@/lib/api/tickets';
import { EVENT_CARDS } from '@/lib/event-workspace';

jest.mock('@/lib/api/identity', () => ({
  identityApi: { searchPeople: jest.fn(), getUser: jest.fn() },
}));
jest.mock('@/lib/api/door-staff', () => ({ doorStaffApi: { list: jest.fn() } }));
jest.mock('@/lib/api/tickets', () => ({
  ASSIGNABLE_USERS_LIMIT: 20,
  ticketsApi: { listAssignableUsers: jest.fn() },
}));
jest.mock('@/lib/api/media', () => ({ mediaApi: { upload: jest.fn() } }));
// core's capabilities: unread unless a test answers them
jest.mock('@/lib/api/capabilities', () => ({
  capabilitiesApi: { get: jest.fn(() => Promise.reject(new Error('unread'))) },
}));
jest.mock('@/lib/api/events', () => ({
  eventsApi: { list: jest.fn().mockResolvedValue([]) },
}));

function Editor({ doorStaffIds }: { doorStaffIds: string[] }) {
  const [value, setValue] = useState<EventFormState>({
    ...emptyEventForm('GECEKODU'),
    reservedId: 'e1',
    doorStaffIds,
  });
  return (
    <EventEditor value={value} onChange={setValue} ownerOptions={['GECEKODU']} assignDoorStaff />
  );
}

describe('EventEditor door staff', () => {
  const forbidden = () => Promise.reject(new ProblemError(403, 'Forbidden'));
  const ADA = { id: 'u-ada', email: 'ada@example.com', firstName: 'Ada', lastName: 'L' };
  const search = () => screen.getByPlaceholderText('Ad, e-posta');

  /** core for a Leader: no reading of the club's users, the event's own lists instead. */
  beforeEach(() => {
    jest.clearAllMocks();
    (capabilitiesApi.get as jest.Mock).mockResolvedValue({ can: { 'user.read': false } });
    (identityApi.getUser as jest.Mock).mockImplementation(forbidden);
    (identityApi.searchPeople as jest.Mock).mockImplementation(forbidden);
    (ticketsApi.listAssignableUsers as jest.Mock).mockResolvedValue([ADA]);
    (doorStaffApi.list as jest.Mock).mockResolvedValue({
      items: [{ id: 'u-staff', name: 'Kapı Görevlisi', status: 'active' }],
    });
  });
  afterAll(() => {
    (capabilitiesApi.get as jest.Mock).mockRejectedValue(new Error('unread'));
  });

  it('names the staff for a Leader and finds a new one without the club’s users', async () => {
    const user = userEvent.setup();
    render(<Editor doorStaffIds={['u-staff']} />);

    expect(await screen.findByText('Kapı Görevlisi')).toBeInTheDocument();
    expect(doorStaffApi.list).toHaveBeenCalledWith('e1');
    expect(screen.queryByText('u-staff')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Kişi ekle' }));
    expect(screen.getByText('En az 2 karakter yaz')).toBeInTheDocument();
    await user.type(search(), 'A');
    expect(ticketsApi.listAssignableUsers).not.toHaveBeenCalled();
    await user.type(search(), 'd');
    await waitFor(() => expect(ticketsApi.listAssignableUsers).toHaveBeenCalledWith('e1', 'Ad'));
    await user.click(await screen.findByText('Ada L'));

    expect(await screen.findByText('ada@example.com')).toBeInTheDocument();
    expect(identityApi.searchPeople).not.toHaveBeenCalled();
    expect(identityApi.getUser).not.toHaveBeenCalled();
    // The one just picked is named already
    expect(doorStaffApi.list).toHaveBeenCalledTimes(1);
  });

  it('keeps the whole club to search for who reads its users (YK)', async () => {
    const user = userEvent.setup();
    (capabilitiesApi.get as jest.Mock).mockResolvedValue({ can: { 'user.read': true } });
    (identityApi.searchPeople as jest.Mock).mockResolvedValue([ADA]);
    render(<Editor doorStaffIds={[]} />);
    await user.click(screen.getByRole('button', { name: 'Kişi ekle' }));
    await user.type(search(), 'Ada');
    expect(await screen.findByText('Ada L')).toBeInTheDocument();
    expect(identityApi.searchPeople).toHaveBeenCalledWith('Ada');
    expect(ticketsApi.listAssignableUsers).not.toHaveBeenCalled();
    expect(doorStaffApi.list).not.toHaveBeenCalled();
  });

  it('tells two people of one name apart by core’s e-mail, and says nothing without one', async () => {
    (doorStaffApi.list as jest.Mock).mockResolvedValue({
      items: [
        { id: 'u-1', name: 'Elif Kaya', email: 'elif@example.com', status: 'active' },
        { id: 'u-2', name: 'Elif Kaya', email: 'elif2@example.com', status: 'active' },
        // An older core sends no e-mail
        { id: 'u-3', name: 'Can Demir', status: 'active' },
      ],
    });
    render(<Editor doorStaffIds={['u-1', 'u-2', 'u-3']} />);
    expect(await screen.findByText('elif@example.com')).toBeInTheDocument();
    expect(screen.getByText('elif2@example.com')).toBeInTheDocument();
    expect(screen.getByText('Can Demir')).toBeInTheDocument();
    expect(screen.queryByText(/undefined/)).not.toBeInTheDocument();
  });

  it('says a Leader’s answer stops at 20 people', async () => {
    const user = userEvent.setup();
    const people = Array.from({ length: 20 }, (_, i) => ({
      id: `p${i}`,
      email: `ada${i}@example.com`,
      firstName: 'Ada',
      lastName: `No ${i}`,
    }));
    (ticketsApi.listAssignableUsers as jest.Mock).mockImplementation((_event, q: string) =>
      Promise.resolve(q === 'Ada' ? people : people.slice(0, 3)),
    );
    render(<Editor doorStaffIds={[]} />);
    await user.click(screen.getByRole('button', { name: 'Kişi ekle' }));
    await user.type(search(), 'Ada');
    expect(await screen.findByText('İlk 20 kişi, aramayı daralt')).toBeInTheDocument();
    await user.type(search(), ' N');
    await waitFor(() =>
      expect(screen.queryByText('İlk 20 kişi, aramayı daralt')).not.toBeInTheDocument(),
    );
  });

  it('never shows an id: a nameless account has a label, unread names a retry', async () => {
    const user = userEvent.setup();
    (doorStaffApi.list as jest.Mock)
      .mockRejectedValueOnce(new ProblemError(503, 'Service Unavailable'))
      .mockResolvedValue({ items: [{ id: 'u-staff', name: '' }] });
    render(<Editor doorStaffIds={['u-staff']} />);
    expect(await screen.findByText('Görevlilerin adları yüklenemedi')).toBeInTheDocument();
    expect(screen.getByText('Adı yüklenemedi')).toBeInTheDocument();
    const card = document.getElementById(EVENT_CARDS.doorStaff)!;
    await user.click(within(card).getByRole('button', { name: 'Yeniden dene' }));
    expect(await screen.findByText('Adsız hesap')).toBeInTheDocument();
    expect(screen.queryByText('Görevlilerin adları yüklenemedi')).not.toBeInTheDocument();
    expect(screen.queryByText('u-staff')).not.toBeInTheDocument();
  });
});

describe('EventEditor door staff search', () => {
  afterAll(() => {
    (capabilitiesApi.get as jest.Mock).mockRejectedValue(new Error('unread'));
  });

  it.each([
    ['a reader of the club’s users', true, () => identityApi.searchPeople],
    ['a Leader', false, () => ticketsApi.listAssignableUsers],
  ])('shows %s whom core found, whatever was typed', async (_who, reads, search) => {
    const user = userEvent.setup();
    (capabilitiesApi.get as jest.Mock).mockResolvedValue({ can: { 'user.read': reads } });
    (search() as jest.Mock).mockResolvedValue([
      { id: 'u-ayse', email: 'ay@example.com', firstName: 'Ayşe', lastName: 'Yılmaz' },
    ]);
    render(<Editor doorStaffIds={[]} />);
    await user.click(screen.getByRole('button', { name: 'Kişi ekle' }));
    await user.click(screen.getByPlaceholderText('Ad, e-posta'));
    await user.paste('ayse yilmaz');
    expect(await screen.findByText('Ayşe Yılmaz')).toBeInTheDocument();
  });
});

describe('EventEditor fields', () => {
  it('has no Aktif switch, as core derives it', () => {
    render(<Editor doorStaffIds={[]} />);
    expect(screen.queryByRole('switch', { name: 'Aktif' })).not.toBeInTheDocument();
    expect(screen.queryByText('Aktif')).not.toBeInTheDocument();
    expect(screen.getByText('Sıralamalı')).toBeInTheDocument();
  });
});

describe('EventEditor feedback form', () => {
  function FeedbackEditor({ onValue }: { onValue: (value: EventFormState) => void }) {
    const [value, setValue] = useState<EventFormState>(emptyEventForm('GECEKODU'));
    return (
      <EventEditor
        value={value}
        onChange={(next) => {
          setValue(next);
          onValue(next);
        }}
        ownerOptions={['GECEKODU']}
      />
    );
  }

  it('picks the mode, keeps the box on by default and brings a Skyforms form back to its own field', async () => {
    const user = userEvent.setup();
    const onValue = jest.fn();
    render(<FeedbackEditor onValue={onValue} />);

    const mode = screen.getByRole('combobox', { name: 'Geri bildirim' });
    expect(mode).toHaveValue('event');
    expect(screen.getByRole('switch', { name: /Etkinlik bitince gönder/ })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    expect(screen.getByText('Yanıtlar kayıt açmaz.')).toBeInTheDocument();
    // The feedback form is fixed: one "Form ekle", for the Form slots alone
    expect(screen.getAllByText('Form ekle')).toHaveLength(1);

    // The Session forms are in Program (bilet 09)
    expect(screen.getByRole('option', { name: 'Oturum başına form' })).toBeInTheDocument();
    await user.selectOptions(mode, 'event_with_sessions');
    expect(onValue).toHaveBeenLastCalledWith(
      expect.objectContaining({ feedbackMode: 'event_with_sessions' }),
    );

    const [, feedbackSkyforms] = screen.getAllByRole('radio', { name: 'Forms' });
    await user.click(feedbackSkyforms!);
    // Skyforms brings the new form back to the feedback field
    const links = screen
      .getAllByRole('link', { name: 'Form oluştur' })
      .map((row) => new URL(row.getAttribute('href') ?? ''))
      .map((url) => new URL(url.searchParams.get('returnTo') ?? '').searchParams.get('formSlot'));
    expect(links).toContain('feedback');
    expect(onValue).toHaveBeenLastCalledWith(
      expect.objectContaining({
        feedbackSlot: expect.objectContaining({ key: 'feedback', mode: 'skyforms' }),
        extraFormUrls: [],
      }),
    );
  });
});

describe('FEEDBACK_MODES', () => {
  it('offers the three modes, the per-Session one too (its forms are in Program)', () => {
    expect(FEEDBACK_MODES.map((mode) => mode.value)).toEqual([
      'event',
      'per_session',
      'event_with_sessions',
    ]);
  });
});

describe('EventEditor certificate rule', () => {
  function RuleEditor({
    initial = {},
    onValue = () => undefined,
    ...props
  }: {
    initial?: Partial<EventFormState>;
    onValue?: (value: EventFormState) => void;
    certificatesHref?: string;
    certificateTemplate?: React.ReactNode;
    legacyRules?: boolean;
    storedRatio?: number;
  }) {
    const [value, setValue] = useState<EventFormState>({
      ...emptyEventForm('GECEKODU'),
      ...initial,
    });
    return (
      <EventEditor
        value={value}
        onChange={(next) => {
          setValue(next);
          onValue(next);
        }}
        ownerOptions={['GECEKODU']}
        {...props}
      />
    );
  }

  const options = () =>
    Array.from(
      (screen.getByRole('combobox', { name: 'Sertifika kuralı' }) as HTMLSelectElement).options,
    ).map((option) => option.textContent);

  it('offers Yok, En az bir oturum and Oturum sayısı, no ratio', () => {
    render(<RuleEditor />);
    expect(options()).toEqual(['Yok', 'En az bir oturum', 'Oturum sayısı']);
  });

  it('says a new event chooses its template once saved, and draws a saved one’s row', () => {
    const { rerender } = render(<RuleEditor />);
    expect(screen.getByText('Kaydettikten sonra şablon seçilir')).toBeInTheDocument();
    rerender(<RuleEditor certificateTemplate={<p>Şablon satırı</p>} />);
    expect(screen.getByText('Şablon satırı')).toBeInTheDocument();
    expect(screen.queryByText('Kaydettikten sonra şablon seçilir')).not.toBeInTheDocument();
  });

  it('writes the count rule at the default threshold and links to the Sertifikalar tab', async () => {
    const user = userEvent.setup();
    const onValue = jest.fn();
    render(
      <RuleEditor
        initial={{ attendanceMinCount: 6 }}
        onValue={onValue}
        certificatesHref="/events/e1/certificates"
      />,
    );
    await user.selectOptions(screen.getByRole('combobox', { name: 'Sertifika kuralı' }), 'count');
    expect(onValue).toHaveBeenLastCalledWith(
      expect.objectContaining({ attendanceRule: 'count', attendanceMinCount: null }),
    );
    expect(
      screen.getByRole('link', { name: 'Eşiği ve oturumları Sertifikalar sekmesinde seç' }),
    ).toHaveAttribute('href', '/events/e1/certificates');
    expect(screen.queryByText('Katılım oranı')).not.toBeInTheDocument();
  });

  it('says a new event chooses the threshold on the Sertifikalar tab once created', async () => {
    const user = userEvent.setup();
    render(<RuleEditor />);
    await user.selectOptions(screen.getByRole('combobox', { name: 'Sertifika kuralı' }), 'count');
    expect(
      screen.getByText('Eşik, etkinlik oluşturulduktan sonra Sertifikalar sekmesinde seçilir.'),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Varsayılan eşik/)).not.toBeInTheDocument();
    expect(
      screen.queryByRole('link', { name: 'Eşiği ve oturumları Sertifikalar sekmesinde seç' }),
    ).not.toBeInTheDocument();
  });

  it("keeps an older event's ratio as it is, without a field to change it", () => {
    render(
      <RuleEditor
        initial={{ attendanceRule: 'ratio', attendanceRatio: 0.67 }}
        storedRatio={0.67}
        certificatesHref="/events/e1/certificates"
      />,
    );
    expect(options()).toEqual(['Yok', 'En az bir oturum', 'Oturum sayısı', 'Oran (%67)']);
    expect(screen.queryByText('Katılım oranı')).not.toBeInTheDocument();
  });

  it('keeps the ratio field on an older core', () => {
    render(<RuleEditor initial={{ attendanceRule: 'ratio', attendanceRatio: 0.5 }} legacyRules />);
    expect(options()).toEqual(['Yok', 'En az bir oturum', 'Oran']);
    expect(screen.getByText('Katılım oranı')).toBeInTheDocument();
  });
});

describe('EventEditor capacity and waiting list', () => {
  function CapacityEditor({
    start,
    activeTickets,
    onValue,
  }: {
    start: Partial<EventFormState>;
    activeTickets?: number;
    onValue?: (value: EventFormState) => void;
  }) {
    const [value, setValue] = useState<EventFormState>({
      ...emptyEventForm('GECEKODU'),
      ...start,
    });
    return (
      <EventEditor
        value={value}
        onChange={(next) => {
          setValue(next);
          onValue?.(next);
        }}
        ownerOptions={['GECEKODU']}
        activeTickets={activeTickets}
      />
    );
  }

  it('offers the waiting list only with a capacity, on by default', async () => {
    const user = userEvent.setup();
    const onValue = jest.fn();
    const { unmount } = render(<CapacityEditor start={{ capacity: 0 }} />);
    expect(screen.getByText('0 = sınırsız')).toBeInTheDocument();
    expect(screen.queryByText('Bekleme listesi açık')).not.toBeInTheDocument();
    unmount();

    render(<CapacityEditor start={{ capacity: 50 }} onValue={onValue} />);
    expect(screen.getByRole('switch', { name: /Bekleme listesi açık/ })).toBeChecked();
    await user.click(screen.getByText('Bekleme listesi açık'));
    expect(onValue).toHaveBeenLastCalledWith(expect.objectContaining({ waitlistEnabled: false }));
    expect(screen.getByText('Dolunca kayıt alınmaz.')).toBeInTheDocument();
  });

  it('picks the door’s mode, automatic by default, and turns the door’s mails off', async () => {
    const user = userEvent.setup();
    const onValue = jest.fn();
    render(<CapacityEditor start={{ capacity: 0 }} onValue={onValue} />);
    const mode = screen.getByRole('combobox', { name: /Kapı düzeni/ });
    expect(mode).toHaveValue('auto');
    expect(
      screen.getByText('Oturum varsa her oturumda kapı; yoksa günde bir etkinlik girişi.'),
    ).toBeInTheDocument();
    await user.selectOptions(mode, 'venue');
    expect(onValue).toHaveBeenLastCalledWith(expect.objectContaining({ entryMode: 'venue' }));
    await user.selectOptions(mode, 'auto');
    expect(onValue).toHaveBeenLastCalledWith(expect.objectContaining({ entryMode: null }));
    expect(screen.getByRole('switch', { name: /Hoş geldin postası/ })).toBeChecked();
    await user.click(screen.getByText('Katılım postası'));
    expect(onValue).toHaveBeenLastCalledWith(
      expect.objectContaining({ attendanceRecordedMail: false }),
    );
  });

  it('greys the door’s mails out while core sends none (ATTENDANCE_MAIL off)', async () => {
    (capabilitiesApi.get as jest.Mock).mockResolvedValueOnce({
      features: { attendanceWelcomeMail: false, attendanceRecordedMail: true },
    });
    render(<CapacityEditor start={{ capacity: 0 }} />);
    const welcome = screen.getByRole('switch', { name: /Hoş geldin postası/ });
    await waitFor(() => expect(welcome).toHaveAttribute('aria-disabled', 'true'));
    expect(welcome).not.toBeChecked();
    expect(screen.getByText('Bu posta şu an kapalı.')).toBeInTheDocument();
    const recorded = screen.getByRole('switch', { name: /Katılım postası/ });
    expect(recorded).not.toHaveAttribute('aria-disabled', 'true');
    expect(recorded).toBeChecked();
  });

  afterEach(() => {
    (capabilitiesApi.get as jest.Mock).mockRejectedValue(new Error('unread'));
  });

  it('offers the day’s summary on a new event only where core knows it', async () => {
    const user = userEvent.setup();
    const onValue = jest.fn();
    const { unmount } = render(<CapacityEditor start={{ capacity: 0 }} />);
    expect(screen.getByRole('switch', { name: /Katılım postası/ })).toBeInTheDocument();
    expect(screen.queryByText('Gün sonu özeti')).not.toBeInTheDocument();
    unmount();

    // Each switch reads them
    (capabilitiesApi.get as jest.Mock).mockResolvedValue({
      features: {
        attendanceWelcomeMail: true,
        attendanceRecordedMail: true,
        attendanceSummaryMail: true,
      },
    });
    render(<CapacityEditor start={{ capacity: 0 }} onValue={onValue} />);
    expect(await screen.findByRole('switch', { name: /Gün sonu özeti/ })).toBeChecked();
    await user.click(screen.getByText('Gün sonu özeti'));
    expect(onValue).toHaveBeenLastCalledWith(
      expect.objectContaining({ attendanceSummaryMail: false }),
    );
  });

  it('hides the door’s mail switches when core sends none (an older core)', () => {
    render(
      <CapacityEditor
        start={{ capacity: 0, attendanceWelcomeMail: undefined, attendanceRecordedMail: undefined }}
      />,
    );
    expect(screen.queryByText('Hoş geldin postası')).not.toBeInTheDocument();
    expect(screen.queryByText('Katılım postası')).not.toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: /Kapı düzeni/ })).toBeInTheDocument();
  });

  it('takes the attendee note when core sends it, and hides it otherwise', async () => {
    const user = userEvent.setup();
    const onValue = jest.fn();
    const { unmount } = render(<CapacityEditor start={{ capacity: 0, attendeeNote: undefined }} />);
    expect(screen.queryByText('Katılımcı notu')).not.toBeInTheDocument();
    unmount();
    render(<CapacityEditor start={{ capacity: 0, attendeeNote: '' }} onValue={onValue} />);
    const note = screen.getByRole('textbox', { name: 'Katılımcı notu' });
    expect(note).toHaveAttribute('maxLength', '1000');
    await user.type(note, 'Wi-Fi');
    expect(onValue).toHaveBeenLastCalledWith(expect.objectContaining({ attendeeNote: 'Wi-Fi' }));
  });

  it('takes the ticket note when core sends it, says where it shows, and hides it otherwise', async () => {
    const user = userEvent.setup();
    const onValue = jest.fn();
    const { unmount } = render(<CapacityEditor start={{ capacity: 0, ticketNote: undefined }} />);
    expect(screen.queryByText('Bilet duyurusu')).not.toBeInTheDocument();
    unmount();
    render(<CapacityEditor start={{ capacity: 0, ticketNote: '' }} onValue={onValue} />);
    const note = screen.getByRole('textbox', { name: 'Bilet duyurusu' });
    expect(note).toHaveAttribute('maxLength', '500');
    expect(note).toHaveAccessibleDescription(
      'Bilet postasında ve hatırlatmada görünür. https bağlantıları tıklanır.',
    );
    await user.type(note, 'Grup');
    expect(onValue).toHaveBeenLastCalledWith(expect.objectContaining({ ticketNote: 'Grup' }));
  });

  it('says nobody is taken out when the capacity goes below the tickets', () => {
    render(<CapacityEditor start={{ capacity: 40 }} activeTickets={52} />);
    expect(
      screen.getByText('52 kayıt var. Kimse çıkarılmaz; yeni kayıt sıraya girer.'),
    ).toBeInTheDocument();
  });
});

describe('EventEditor external registration link', () => {
  it('takes the link in Kayıt ve form and says why a plain http one is refused', async () => {
    const user = userEvent.setup();
    render(<Editor doorStaffIds={[]} />);
    const field = screen.getByRole('textbox', { name: 'Dış kayıt bağlantısı' });
    expect(field.closest('section')).toHaveAttribute('id', 'basvuru');
    await user.type(field, 'http://forms.office.com/r/x');
    expect(field).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByText(/https:\/\/ ile başlayan/)).toBeInTheDocument();
    await user.clear(field);
    await user.type(field, 'https://forms.office.com/r/x');
    expect(field).toHaveAttribute('aria-invalid', 'false');
    expect(screen.getByText(/Katılımcılar → İçe aktar/)).toBeInTheDocument();
  });

  it('warns on a Skyforms address and moves it to Başvuru formu', async () => {
    const user = userEvent.setup();
    let latest: EventFormState | null = null;
    function Watched() {
      const [value, setValue] = useState<EventFormState>(emptyEventForm('GECEKODU'));
      return (
        <EventEditor
          value={value}
          onChange={(next) => {
            latest = next;
            setValue(next);
          }}
          ownerOptions={['GECEKODU']}
        />
      );
    }
    render(<Watched />);
    const id = '3f2b8c1e-5d4a-4e6f-9a1b-2c3d4e5f6a7b';
    const field = screen.getByRole('textbox', { name: 'Dış kayıt bağlantısı' });
    await user.type(field, `https://forms.yildizskylab.com/${id}`);
    expect(field).toHaveAttribute('aria-invalid', 'false');
    expect(screen.getByText(/yanıtları bilete dönmez/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Başvuru formuna taşı' }));
    expect(field).toHaveValue('');
    expect(screen.queryByText(/yanıtları bilete dönmez/)).not.toBeInTheDocument();
    expect(latest!.externalRegistrationUrl).toBe('');
    expect(latest!.formUrl).toBe(`https://forms.yildizskylab.com/${id}`);
    expect(latest!.formSlots[0]).toMatchObject({ key: 'apply', mode: 'skyforms' });
  });
});
