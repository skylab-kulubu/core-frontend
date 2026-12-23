/** @jest-environment node */

import { ProblemError } from '@/lib/api/core';
import { emptyEventForm } from '@/components/scheduling/EventEditor';
import type { CoreEvent } from '@/lib/api/events';
import { formStateFromEvent } from '@/lib/event-draft';
import {
  eventBodyFromForm,
  eventFieldsFromForm,
  eventPatchFromForm,
  EventSaveIncomplete,
  saveEventWithSeason,
  timeOrPlaceChanges,
} from '@/lib/scheduling/save-event';

const form = {
  ...emptyEventForm('GECEKODU'),
  name: 'Gecekodu',
  location: 'YTÜ',
  imageIds: ['g1'],
};

/** Core answering every call: a created or updated Event, and a failing gallery. */
function coreWithFailingGallery() {
  global.fetch = jest.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.endsWith('/images')) {
      return Response.json(
        { title: 'Unprocessable Content', status: 422, code: 'media_not_linkable' },
        { status: 422 },
      );
    }
    return Response.json({ id: 'e-new', name: 'Gecekodu', images: [] }, { status: 201 });
  }) as typeof fetch;
}

/** A saved Event with a Skyforms başvuru form and an external CTF form, both with links. */
const savedEvent: CoreEvent = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'SkyDays',
  description: '',
  location: 'YTÜ',
  ownerTeam: 'GECEKODU',
  formUrl: 'https://forms.yildizskylab.com/22222222-2222-4222-8222-222222222222',
  formAlias: 'gecekodu-skydays2026',
  extraFormUrls: [{ label: 'CTF', url: 'https://ctf.example.test', alias: 'skydays-ctf2026' }],
  capacity: 0,
  startDate: '2026-05-01T09:00:00.000Z',
  active: true,
  ranked: false,
  images: [],
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

type CoreCall = { method: string; url: string; body?: Record<string, unknown> };

/**
 * Core answering every call for `event`: creating a `taken` alias answers
 * 409, any other alias gets a new link. Returns the calls it received.
 */
function coreWithTakenAliases(event: CoreEvent, taken: string[]): CoreCall[] {
  const calls: CoreCall[] = [];
  global.fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    // Through the panel's server (/api/bff/core): kept as core's address
    const url = String(input).replace(/^\/api\/bff\/core\//, 'https://core.test/');
    const method = init?.method ?? 'GET';
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
    calls.push({ method, url, body });
    if (method === 'POST' && url.endsWith('/v1/urls')) {
      if (taken.includes(body.alias)) {
        return Response.json({ title: 'Conflict', status: 409 }, { status: 409 });
      }
      return Response.json({ id: 'u-new', ...body }, { status: 201 });
    }
    return Response.json({ ...event, ...body });
  }) as typeof fetch;
  return calls;
}

function eventUpdate(calls: CoreCall[]): Record<string, unknown> | undefined {
  return calls.find((call) => call.method === 'PATCH' && call.url.includes('/v1/events'))?.body;
}

function urlPosts(calls: CoreCall[]): unknown[] {
  return calls
    .filter((call) => call.method === 'POST' && call.url.endsWith('/v1/urls'))
    .map((call) => call.body);
}

describe('saveEventWithSeason', () => {
  const realFetch = global.fetch;
  afterAll(() => {
    global.fetch = realFetch;
  });

  it('names the created Event when a later step of a new Event fails', async () => {
    coreWithFailingGallery();

    const failure = saveEventWithSeason(form);

    await expect(failure).rejects.toBeInstanceOf(EventSaveIncomplete);
    await expect(failure).rejects.toMatchObject({
      eventId: 'e-new',
      cause: expect.objectContaining({ status: 422, code: 'media_not_linkable' }),
    });
  });

  it('passes an update failure through as it is', async () => {
    coreWithFailingGallery();

    const failure = saveEventWithSeason(form, 'e-new');

    await expect(failure).rejects.toBeInstanceOf(ProblemError);
    await expect(failure).rejects.toMatchObject({ code: 'media_not_linkable' });
  });

  it('sends no active flag, which core derives from status and dates', async () => {
    const calls = coreWithTakenAliases(savedEvent, []);

    await saveEventWithSeason(formStateFromEvent(savedEvent), savedEvent.id);

    expect(eventUpdate(calls)).not.toHaveProperty('active');
  });

  it('sends the answer about telling the ticket holders with an update, and none without one', async () => {
    const calls = coreWithTakenAliases(savedEvent, []);
    const base = formStateFromEvent(savedEvent);

    await saveEventWithSeason({ ...base, location: 'Oditoryum' }, savedEvent.id, base, {
      notifyTicketHolders: false,
    });
    expect(eventUpdate(calls)).toEqual({ location: 'Oditoryum', notifyTicketHolders: false });

    calls.length = 0;
    await saveEventWithSeason({ ...base, location: 'Oditoryum' }, savedEvent.id, base);
    expect(eventUpdate(calls)).not.toHaveProperty('notifyTicketHolders');
  });

  it('creates every new Event as a draft, and never sends a status on update', async () => {
    const calls = coreWithTakenAliases(savedEvent, []);

    await saveEventWithSeason({ ...form, imageIds: [] });
    await saveEventWithSeason(formStateFromEvent(savedEvent), savedEvent.id);

    const create = calls.find((call) => call.method === 'POST' && call.url.endsWith('/v1/events'));
    expect(create?.body).toMatchObject({ status: 'draft' });
    expect(eventUpdate(calls)).not.toHaveProperty('status');
  });

  it('sends the applying deadline, and null to remove it', async () => {
    const calls = coreWithTakenAliases(savedEvent, []);
    const loaded = formStateFromEvent({
      ...savedEvent,
      registrationClosesAt: '2026-04-30T21:00:00.000Z',
    });

    await saveEventWithSeason(loaded, savedEvent.id);
    expect(eventUpdate(calls)).toMatchObject({ registrationClosesAt: '2026-04-30T21:00:00.000Z' });

    calls.length = 0;
    await saveEventWithSeason({ ...loaded, registrationClosesAt: '' }, savedEvent.id);
    expect(eventUpdate(calls)).toMatchObject({ registrationClosesAt: null });
  });

  it('re-saving a loaded Event keeps the aliases it already saved', async () => {
    const calls = coreWithTakenAliases(savedEvent, ['gecekodu-skydays2026', 'skydays-ctf2026']);

    await saveEventWithSeason(formStateFromEvent(savedEvent), savedEvent.id);

    expect(eventUpdate(calls)).toMatchObject({
      formAlias: 'gecekodu-skydays2026',
      extraFormUrls: [{ label: 'CTF', url: 'https://ctf.example.test', alias: 'skydays-ctf2026' }],
    });
    expect(urlPosts(calls)).toEqual([
      { url: savedEvent.formUrl, alias: 'gecekodu-skydays2026' },
      { url: 'https://ctf.example.test', alias: 'skydays-ctf2026' },
    ]);
  });

  it('creates a saved alias whose link was never created under the same name', async () => {
    const calls = coreWithTakenAliases(savedEvent, []);

    await saveEventWithSeason(formStateFromEvent(savedEvent), savedEvent.id);

    expect(eventUpdate(calls)).toMatchObject({
      formAlias: 'gecekodu-skydays2026',
      extraFormUrls: [{ alias: 'skydays-ctf2026' }],
    });
  });

  it('still numbers a taken alias when the form address changed', async () => {
    const calls = coreWithTakenAliases(savedEvent, ['skydays-ctf2026']);
    const form = formStateFromEvent(savedEvent);
    const formSlots = (form.formSlots ?? []).map((slot) =>
      slot.label === 'CTF' ? { ...slot, url: 'https://ctf2.example.test' } : slot,
    );

    await saveEventWithSeason({ ...form, formSlots }, savedEvent.id);

    expect(eventUpdate(calls)).toMatchObject({
      extraFormUrls: [{ url: 'https://ctf2.example.test', alias: 'skydays-ctf2026-2026' }],
    });
  });
});

describe('timeOrPlaceChanges (what core tells the ticket holders of)', () => {
  const base = formStateFromEvent(savedEvent);

  it('names a new start or end as time and a new location text as place', () => {
    expect(timeOrPlaceChanges({ ...base, startDate: '2026-05-01T14:00' }, base)).toEqual(['time']);
    expect(timeOrPlaceChanges({ ...base, endDate: '2026-05-01T18:00' }, base)).toEqual(['time']);
    expect(timeOrPlaceChanges({ ...base, location: 'Oditoryum' }, base)).toEqual(['place']);
    expect(
      timeOrPlaceChanges({ ...base, location: 'Oditoryum', startDate: '2026-05-02T09:00' }, base),
    ).toEqual(['time', 'place']);
  });

  it('names nothing for another field, the map point or spaces around the location', () => {
    expect(
      timeOrPlaceChanges({ ...base, name: 'SkyDays 2026', description: 'Yeni' }, base),
    ).toEqual([]);
    expect(timeOrPlaceChanges({ ...base, locationLat: 41.02, locationLng: 28.89 }, base)).toEqual(
      [],
    );
    expect(timeOrPlaceChanges({ ...base, location: ' YTÜ ' }, base)).toEqual([]);
  });
});

describe('eventPatchFromForm (core keeps a field left out)', () => {
  const loaded = formStateFromEvent({
    ...savedEvent,
    endDate: '2026-05-01T17:00:00.000Z',
    linkedin: 'https://linkedin.com/x',
    prizeInfo: 'Kupa',
    capacity: 40,
    coverImageId: '33333333-3333-4333-8333-333333333333',
    attendanceRule: 'ratio',
    attendanceRatio: 0.5,
    registrationClosesAt: '2026-04-30T21:00:00.000Z',
    seasonId: '44444444-4444-4444-8444-444444444444',
  });

  it('sends only what changed since the form opened', () => {
    expect(eventPatchFromForm(loaded, loaded)).toEqual({});
    expect(eventPatchFromForm({ ...loaded, prizeInfo: 'Madalya' }, loaded)).toEqual({
      prizeInfo: 'Madalya',
    });
  });

  it.each([
    ['end date', { endDate: '' }, { endDate: null }],
    ['capacity', { capacity: 0 }, { capacity: 0 }],
    ['prize', { prizeInfo: '' }, { prizeInfo: null }],
    ['LinkedIn', { linkedin: '' }, { linkedin: null }],
    ['cover', { coverImageId: '' }, { coverImageId: null }],
    ['deadline', { registrationClosesAt: '' }, { registrationClosesAt: null }],
    ['description', { description: 'x' }, { description: 'x' }],
    [
      'certificate rule (the ratio goes with it)',
      { attendanceRule: 'once' },
      { attendanceRule: 'once', attendanceRatio: null },
    ],
    [
      'ratio for the count rule at its default threshold',
      { attendanceRule: 'count', attendanceMinCount: null },
      { attendanceRule: 'count', attendanceRatio: null },
    ],
  ])('clears the %s with an explicit value', (_name, change, expected) => {
    expect(eventPatchFromForm({ ...loaded, ...change }, loaded)).toEqual(expected);
  });

  it('clears the forms with null and an empty list', () => {
    // The apply slot emptied and the extra form removed
    const [apply] = loaded.formSlots;
    const cleared = { ...loaded, formSlots: [{ ...apply!, url: '', alias: '', saved: undefined }] };
    const patch = eventPatchFromForm(cleared, loaded);
    expect(patch).toMatchObject({ formUrl: null, formAlias: null, extraFormUrls: [] });
    expect(patch).not.toHaveProperty('name');
  });

  it('sends every field without a base, with null for the empty ones and no status', () => {
    const fields = eventFieldsFromForm({ ...loaded, endDate: '', linkedin: '' });
    expect(fields).toMatchObject({ name: 'SkyDays', endDate: null, linkedin: null, ranked: false });
    expect(fields).not.toHaveProperty('status');
    expect(fields).not.toHaveProperty('active');
    expect(fields).not.toHaveProperty('id');
  });

  it('leaves out an empty Owner team, which core does not clear', () => {
    expect(eventFieldsFromForm({ ...loaded, ownerTeam: ' ' })).not.toHaveProperty('ownerTeam');
  });
});

describe('the feedback form', () => {
  const realFetch = global.fetch;
  afterAll(() => {
    global.fetch = realFetch;
  });
  const feedbackUrl = 'https://forms.yildizskylab.com/55555555-5555-4555-8555-555555555555';
  const withFeedback: CoreEvent = {
    ...savedEvent,
    feedbackMode: 'event',
    feedbackAutoSend: true,
    feedbackFormUrl: feedbackUrl,
    feedbackFormAlias: 'gecekodu-skydaysgeribildirim2026',
  };
  const loaded = formStateFromEvent(withFeedback);

  it('sends only the feedback field that changed, and null to take the form off', () => {
    expect(eventPatchFromForm(loaded, loaded)).toEqual({});
    expect(eventPatchFromForm({ ...loaded, feedbackMode: 'per_session' }, loaded)).toEqual({
      feedbackMode: 'per_session',
    });
    expect(eventPatchFromForm({ ...loaded, feedbackAutoSend: false }, loaded)).toEqual({
      feedbackAutoSend: false,
    });
    const cleared = { ...loaded, feedbackSlot: { ...loaded.feedbackSlot, url: '', alias: '' } };
    expect(eventPatchFromForm(cleared, loaded)).toEqual({
      feedbackFormUrl: null,
      feedbackFormAlias: null,
    });
  });

  it('gives a new feedback form its link, and keeps it out of the Form slots', async () => {
    const calls = coreWithTakenAliases(savedEvent, []);
    const base = formStateFromEvent(savedEvent);
    const form = { ...base, feedbackSlot: { ...base.feedbackSlot, url: feedbackUrl } };

    await saveEventWithSeason(form, savedEvent.id, base);

    expect(urlPosts(calls)).toContainEqual({
      url: feedbackUrl,
      alias: 'gecekodu-skydaysgeribildirim2026',
    });
    const update = eventUpdate(calls);
    expect(update).toMatchObject({
      feedbackFormUrl: feedbackUrl,
      feedbackFormAlias: 'gecekodu-skydaysgeribildirim2026',
    });
    expect(update).not.toHaveProperty('extraFormUrls');
  });

  it('creates a new Event with the mode and the box on by default', async () => {
    const calls = coreWithTakenAliases(savedEvent, []);

    await saveEventWithSeason({ ...form, imageIds: [] });

    const create = calls.find((call) => call.method === 'POST' && call.url.endsWith('/v1/events'));
    expect(create?.body).toMatchObject({ feedbackMode: 'event', feedbackAutoSend: true });
    expect(create?.body).not.toHaveProperty('feedbackFormUrl');
  });
});

describe('saveEventWithSeason and the season', () => {
  const realFetch = global.fetch;
  afterAll(() => {
    global.fetch = realFetch;
  });

  it('takes an emptied season off the Event, and touches none it never had', async () => {
    const withSeason = { ...savedEvent, seasonId: '44444444-4444-4444-8444-444444444444' };
    let calls = coreWithTakenAliases(withSeason, []);
    const loaded = formStateFromEvent(withSeason);

    await saveEventWithSeason({ ...loaded, seasonId: '' }, withSeason.id, loaded);
    expect(calls.map((call) => `${call.method} ${new URL(call.url).pathname}`)).toContain(
      `DELETE /v1/events/${withSeason.id}/season`,
    );

    calls = coreWithTakenAliases(savedEvent, []);
    const plain = formStateFromEvent(savedEvent);
    await saveEventWithSeason(plain, savedEvent.id, plain);
    expect(calls.some((call) => call.method === 'DELETE')).toBe(false);
    expect(eventUpdate(calls)).toEqual({});
  });
});

describe("the Event's place (core docs/event-location.md)", () => {
  const placed = {
    ...form,
    location: 'YTÜ Davutpaşa',
    locationAddress: ' Davutpaşa Cd. No:127 ',
    locationLat: 41.025376,
    locationLng: 28.889648,
  };

  it('creates an Event with its point and address, and without them when empty', () => {
    expect(eventBodyFromForm(placed)).toMatchObject({
      location: 'YTÜ Davutpaşa',
      locationLat: 41.025376,
      locationLng: 28.889648,
      locationAddress: 'Davutpaşa Cd. No:127',
    });
    const plain = eventBodyFromForm(form);
    expect(plain).not.toHaveProperty('locationLat');
    expect(plain).not.toHaveProperty('locationLng');
    expect(plain).not.toHaveProperty('locationAddress');
  });

  it('sends the point as a pair when it moves, and null for both when it is taken off', () => {
    const moved = { ...placed, locationLat: 41.05046, locationLng: 29.01103 };
    expect(eventPatchFromForm(moved, placed)).toEqual({
      locationLat: 41.05046,
      locationLng: 29.01103,
    });
    // One coordinate changed still sends the pair: core refuses one alone
    expect(eventPatchFromForm({ ...placed, locationLng: 29 }, placed)).toEqual({
      locationLat: 41.025376,
      locationLng: 29,
    });
    expect(
      eventPatchFromForm({ ...placed, locationLat: undefined, locationLng: undefined }, placed),
    ).toEqual({ locationLat: null, locationLng: null });
    expect(eventPatchFromForm({ ...placed, locationAddress: '' }, placed)).toEqual({
      locationAddress: null,
    });
    expect(eventPatchFromForm(placed, placed)).toEqual({});
  });

  it('reads the place of a saved Event into the form', () => {
    const state = formStateFromEvent({
      ...savedEvent,
      locationLat: 41.025376,
      locationLng: 28.889648,
      locationAddress: 'Davutpaşa Cd. No:127',
    });
    expect(state).toMatchObject({
      locationLat: 41.025376,
      locationLng: 28.889648,
      locationAddress: 'Davutpaşa Cd. No:127',
    });
    expect(formStateFromEvent(savedEvent)).toMatchObject({
      locationLat: undefined,
      locationLng: undefined,
      locationAddress: '',
    });
  });
});

describe('the count rule threshold', () => {
  it('sends the threshold with the count rule alone', () => {
    const base = formStateFromEvent({
      ...savedEvent,
      attendanceRule: 'count',
      attendanceMinCount: 6,
    });
    expect(base.attendanceMinCount).toBe(6);
    expect(eventPatchFromForm({ ...base, attendanceRule: 'once' }, base)).toEqual({
      attendanceRule: 'once',
      attendanceMinCount: null,
    });
    expect(eventFieldsFromForm(base).attendanceMinCount).toBe(6);
    expect(eventBodyFromForm({ ...base, attendanceMinCount: null }).attendanceMinCount).toBe(
      undefined,
    );
  });
});

describe('the waiting list switch', () => {
  it('sends the switch only when changed, and leaves it to core on an older Event', () => {
    const loaded = formStateFromEvent({ ...savedEvent, capacity: 50, waitlistEnabled: true });
    expect(eventPatchFromForm(loaded, loaded)).toEqual({});
    expect(eventPatchFromForm({ ...loaded, waitlistEnabled: false }, loaded)).toEqual({
      waitlistEnabled: false,
    });
    const older = formStateFromEvent({ ...savedEvent, capacity: 50 });
    expect(eventPatchFromForm(older)).not.toHaveProperty('waitlistEnabled');
  });
});

describe('the external registration link (core docs/attendee-import.md)', () => {
  it('sends a trimmed link on create and leaves an empty one out', () => {
    expect(
      eventBodyFromForm({ ...form, externalRegistrationUrl: ' https://forms.office.com/r/x ' }),
    ).toMatchObject({ externalRegistrationUrl: 'https://forms.office.com/r/x' });
    expect(eventBodyFromForm(form)).not.toHaveProperty(
      'externalRegistrationUrl',
      expect.anything(),
    );
  });

  it('loads the link, sends only a change, and clears it with null', () => {
    const loaded = formStateFromEvent({
      ...savedEvent,
      externalRegistrationUrl: 'https://forms.office.com/r/x',
    });
    expect(loaded.externalRegistrationUrl).toBe('https://forms.office.com/r/x');
    expect(eventPatchFromForm(loaded, loaded)).toEqual({});
    expect(eventPatchFromForm({ ...loaded, externalRegistrationUrl: '' }, loaded)).toEqual({
      externalRegistrationUrl: null,
    });
    expect(formStateFromEvent(savedEvent).externalRegistrationUrl).toBe('');
  });
});

describe('the door’s mode and mails', () => {
  it('reads null as automatic and sends only what changed', () => {
    const loaded = formStateFromEvent({
      ...savedEvent,
      entryMode: null,
      effectiveEntryMode: 'venue',
      attendanceWelcomeMail: true,
      attendanceRecordedMail: true,
    });
    expect(eventPatchFromForm(loaded, loaded)).toEqual({});
    expect(eventPatchFromForm({ ...loaded, entryMode: 'venue' }, loaded)).toEqual({
      entryMode: 'venue',
    });
    const venue = { ...loaded, entryMode: 'venue' as const };
    expect(eventPatchFromForm({ ...venue, entryMode: null }, venue)).toEqual({ entryMode: null });
    expect(eventPatchFromForm({ ...loaded, attendanceRecordedMail: false }, loaded)).toEqual({
      attendanceRecordedMail: false,
    });
    const summary = formStateFromEvent({ ...savedEvent, attendanceSummaryMail: true });
    expect(eventPatchFromForm(summary, summary)).toEqual({});
    expect(eventPatchFromForm({ ...summary, attendanceSummaryMail: false }, summary)).toEqual({
      attendanceSummaryMail: false,
    });
  });

  it('leaves them to core on an older Event and on a new one not touched', () => {
    const older = formStateFromEvent(savedEvent);
    const patch = eventPatchFromForm(older);
    expect(patch).not.toHaveProperty('entryMode');
    expect(patch).not.toHaveProperty('attendanceWelcomeMail');
    expect(patch).not.toHaveProperty('attendanceSummaryMail');
    expect(eventBodyFromForm(older)).not.toHaveProperty('attendanceRecordedMail');
  });
});

describe('the attendee note', () => {
  it('is sent trimmed when changed, "" clears it, a new event leaves an empty one out', () => {
    const loaded = formStateFromEvent({ ...savedEvent, attendeeNote: 'Wi-Fi: SKYLAB' });
    expect(eventPatchFromForm(loaded, loaded)).toEqual({});
    expect(
      eventPatchFromForm({ ...loaded, attendeeNote: '  Wi-Fi: SKYLAB-2\nSalon D-001 ' }, loaded),
    ).toEqual({ attendeeNote: 'Wi-Fi: SKYLAB-2\nSalon D-001' });
    expect(eventPatchFromForm({ ...loaded, attendeeNote: '' }, loaded)).toEqual({
      attendeeNote: '',
    });
    expect(eventBodyFromForm({ ...loaded, attendeeNote: '' })).not.toHaveProperty('attendeeNote');
    expect(eventBodyFromForm({ ...loaded, attendeeNote: 'Wi-Fi' }).attendeeNote).toBe('Wi-Fi');
    // Core sends it to who may edit the event alone: otherwise nothing is written back
    expect(eventPatchFromForm(formStateFromEvent(savedEvent))).not.toHaveProperty('attendeeNote');
  });
});

describe('the ticket note', () => {
  it('is sent trimmed when changed, "" clears it, a new event leaves an empty one out', () => {
    const loaded = formStateFromEvent({ ...savedEvent, ticketNote: 'https://chat.whatsapp.com/A' });
    expect(eventPatchFromForm(loaded, loaded)).toEqual({});
    expect(
      eventPatchFromForm({ ...loaded, ticketNote: '  Grup: https://chat.whatsapp.com/B ' }, loaded),
    ).toEqual({ ticketNote: 'Grup: https://chat.whatsapp.com/B' });
    expect(eventPatchFromForm({ ...loaded, ticketNote: '' }, loaded)).toEqual({ ticketNote: '' });
    expect(eventBodyFromForm({ ...loaded, ticketNote: '' })).not.toHaveProperty('ticketNote');
    expect(eventBodyFromForm({ ...loaded, ticketNote: 'Grup' }).ticketNote).toBe('Grup');
    // An older core, or a reader who may not see it: nothing is written back
    expect(eventPatchFromForm(formStateFromEvent(savedEvent))).not.toHaveProperty('ticketNote');
  });
});

describe('a new event’s door mails', () => {
  it('sends a switch only when turned off', () => {
    const fresh = emptyEventForm('GECEKODU');
    expect(fresh.attendanceWelcomeMail).toBe(true);
    expect(eventBodyFromForm(fresh)).not.toHaveProperty('attendanceWelcomeMail');
    expect(eventBodyFromForm({ ...fresh, attendanceSummaryMail: true })).not.toHaveProperty(
      'attendanceSummaryMail',
    );
    expect(eventBodyFromForm({ ...fresh, attendanceSummaryMail: false })).toMatchObject({
      attendanceSummaryMail: false,
    });
    expect(eventBodyFromForm({ ...fresh, attendanceRecordedMail: false })).toMatchObject({
      attendanceRecordedMail: false,
    });
  });
});

describe('"Sertifikaları otomatik gönder" (attendanceAutoFinalize)', () => {
  it('a new Event sends it off; an edit sends a change; an older core gets none', () => {
    const fresh = emptyEventForm('GECEKODU');
    expect(fresh.attendanceAutoFinalize).toBe(false);
    expect(eventBodyFromForm(fresh)).toMatchObject({ attendanceAutoFinalize: false });
    expect(eventBodyFromForm({ ...fresh, attendanceAutoFinalize: true })).toMatchObject({
      attendanceAutoFinalize: true,
    });

    const loaded = formStateFromEvent({ ...savedEvent, attendanceAutoFinalize: true });
    expect(loaded.attendanceAutoFinalize).toBe(true);
    expect(eventPatchFromForm(loaded, loaded)).toEqual({});
    expect(eventPatchFromForm({ ...loaded, attendanceAutoFinalize: false }, loaded)).toEqual({
      attendanceAutoFinalize: false,
    });

    const older = formStateFromEvent(savedEvent);
    expect(older.attendanceAutoFinalize).toBeUndefined();
    expect(eventPatchFromForm(older)).not.toHaveProperty('attendanceAutoFinalize');
  });
});

describe('"Otomatik bilet gönder" (formResponsesAutoTicket)', () => {
  it('a new Event sends it only when off; an edit sends a change; an older core gets none', () => {
    const fresh = emptyEventForm('GECEKODU');
    expect(fresh.formResponsesAutoTicket).toBe(true);
    expect(eventBodyFromForm(fresh)).not.toHaveProperty('formResponsesAutoTicket');
    expect(eventBodyFromForm({ ...fresh, formResponsesAutoTicket: false })).toMatchObject({
      formResponsesAutoTicket: false,
    });

    const loaded = formStateFromEvent({ ...savedEvent, formResponsesAutoTicket: true });
    expect(eventPatchFromForm(loaded, loaded)).toEqual({});
    expect(eventPatchFromForm({ ...loaded, formResponsesAutoTicket: false }, loaded)).toEqual({
      formResponsesAutoTicket: false,
    });

    const older = formStateFromEvent(savedEvent);
    expect(eventPatchFromForm(older)).not.toHaveProperty('formResponsesAutoTicket');
  });
});

describe('Görünüm (theme, ticketAccentColor)', () => {
  it('a new Event sends only what was chosen; an edit sends a change; an older core gets none', () => {
    const fresh = emptyEventForm('ARTLAB');
    expect(eventBodyFromForm(fresh)).not.toHaveProperty('theme');
    expect(eventBodyFromForm({ ...fresh, theme: null, ticketAccentColor: ' ' })).not.toHaveProperty(
      'ticketAccentColor',
    );
    expect(
      eventBodyFromForm({ ...fresh, theme: 'artlab', ticketAccentColor: ' #f5b82e ' }),
    ).toMatchObject({ theme: 'artlab', ticketAccentColor: '#F5B82E' });

    const loaded = formStateFromEvent({ ...savedEvent, theme: 'artlab' });
    expect(eventPatchFromForm(loaded, loaded)).toEqual({});
    expect(eventPatchFromForm({ ...loaded, theme: null }, loaded)).toEqual({ theme: null });
    expect(eventPatchFromForm({ ...loaded, ticketAccentColor: '' }, loaded)).toEqual({
      ticketAccentColor: null,
    });

    const older = formStateFromEvent(savedEvent);
    expect(eventPatchFromForm(older)).not.toHaveProperty('theme');
    expect(eventPatchFromForm(older)).not.toHaveProperty('ticketAccentColor');
  });
});
