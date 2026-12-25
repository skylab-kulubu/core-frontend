import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import EventRegistrationSettingsPage from '@/app/(authorized)/(panel)/events/[id]/(workspace)/participants/settings/page';
import EventAppearanceSettingsPage from '@/app/(authorized)/(panel)/events/[id]/(workspace)/settings/appearance/page';
import { ProblemError } from '@/lib/api/core';
import { eventsApi } from '@/lib/api/events';
import { ticketImageApi } from '@/lib/api/ticket-image';
import { ticketPreviewApi } from '@/lib/api/ticket-preview';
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
jest.mock('@/lib/api/raffles', () => jest.requireActual('@/test/event-workspace').rafflesModule);
jest.mock('@/lib/api/capabilities', () => ({
  capabilitiesApi: { get: jest.fn(() => Promise.reject(new TypeError('Failed to fetch'))) },
}));
jest.mock('@/lib/scheduling/save-event', () =>
  jest.requireActual('@/test/event-workspace').saveEventModule(),
);
jest.mock('@/lib/api/event-themes', () => ({
  ...jest.requireActual('@/lib/api/event-themes'),
  eventThemesApi: { list: jest.fn(() => Promise.resolve([])) },
}));
jest.mock('@/lib/api/ticket-image', () => ({
  ticketImageApi: { get: jest.fn(), save: jest.fn() },
}));
jest.mock('@/lib/api/ticket-preview', () => ({ ticketPreviewApi: { draw: jest.fn() } }));

const draw = ticketPreviewApi.draw as jest.Mock;
const open = jest.fn();
const pdf = new Blob(['%PDF-1.7'], { type: 'application/pdf' });

const appearance = () =>
  renderEventTab(<EventAppearanceSettingsPage />, '/events/e1/settings/appearance');
const button = () => screen.findByRole('button', { name: 'Örnek bileti gör' });

describe('Örnek bileti gör', () => {
  beforeEach(() => {
    primeEventWorkspace();
    signInAs(['/UYELER/ORGANIZASYON/GECEKODU/LIDERLER']);
    (ticketImageApi.get as jest.Mock).mockResolvedValue({
      source: 'auto',
      coverChanged: false,
      band: { widthMm: 174, heightMm: 40 },
    });
    draw.mockReset();
    open.mockReset().mockReturnValue({});
    window.open = open;
    URL.createObjectURL = jest.fn(() => 'blob:ornek');
    URL.revokeObjectURL = jest.fn();
  });

  it('draws the event once and opens the PDF in a new tab', async () => {
    let finish: (blob: Blob) => void = () => {};
    draw.mockReturnValue(new Promise<Blob>((resolve) => (finish = resolve)));
    await appearance();
    const ask = await button();
    // Two clicks in one frame, before the button can show it works
    act(() => {
      ask.click();
      ask.click();
    });
    expect(await screen.findByRole('button', { name: 'Çiziliyor…' })).toBeDisabled();
    expect(draw).toHaveBeenCalledTimes(1);
    expect(draw).toHaveBeenCalledWith('e1', expect.any(AbortSignal));
    expect(open).not.toHaveBeenCalled();

    await act(async () => finish(pdf));
    expect(open).toHaveBeenCalledWith('blob:ornek', '_blank');
    expect(await button()).toBeEnabled();
  });

  it('downloads the PDF when the browser blocks the tab', async () => {
    draw.mockResolvedValue(pdf);
    open.mockReturnValue(null);
    const names: string[] = [];
    const click = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      names.push(this.download);
    });
    await appearance();
    await userEvent.setup().click(await button());
    await waitFor(() => expect(names).toEqual(['ornek-bilet-gecekodu.pdf']));
    click.mockRestore();
  });

  it('waits for the save while the theme card holds a change', async () => {
    const user = userEvent.setup();
    await appearance();
    const color = await screen.findByRole('textbox', { name: 'Vurgu rengi' });
    await user.type(color, '#112233');
    const ask = await button();
    expect(ask).toBeDisabled();
    expect(ask).toHaveAccessibleDescription('Önce kaydet: örnek, kayıtlı hâliyle çizilir.');

    await user.clear(color);
    expect(await button()).toBeEnabled();
  });

  it('waits for the ticket note beside the ticket image, not for the capacity', async () => {
    const user = userEvent.setup();
    (eventsApi.get as jest.Mock).mockResolvedValue({ ...workspaceEvent, ticketNote: '' });
    await renderEventTab(<EventRegistrationSettingsPage />, '/events/e1/participants/settings');
    const note = await screen.findByRole('textbox', { name: 'Bilet duyurusu' });
    fireEvent.change(screen.getByRole('spinbutton', { name: /^Kontenjan/ }), {
      target: { value: '25' },
    });
    expect(await button()).toBeEnabled();
    await user.type(note, 'Kapı 18.00');
    expect(await button()).toBeDisabled();
  });

  it.each([
    [
      new ProblemError(429, 'Too Many Requests', {
        code: 'ticket_preview_rate_limited',
        fields: { retryAfterSeconds: 42 },
      }),
      'Çok fazla örnek bilet açıldı; 42 saniye sonra dene.',
    ],
    [
      new ProblemError(503, 'Service Unavailable', {
        code: 'ticket_pdf_unavailable',
        fields: { retryAfterSeconds: 30 },
      }),
      'Bilet şu an çizilemiyor; 30 saniye sonra dene.',
    ],
  ])('says when to try again and keeps the button (%#)', async (refusal, text) => {
    draw.mockRejectedValueOnce(refusal).mockResolvedValue(pdf);
    const user = userEvent.setup();
    await appearance();
    await user.click(await button());
    expect(await screen.findByText(text)).toBeInTheDocument();
    await user.click(await button());
    await waitFor(() => expect(open).toHaveBeenCalled());
    expect(screen.queryByText(text)).not.toBeInTheDocument();
  });

  it.each([
    [new ProblemError(404, 'Not Found'), 'Örnek bilet henüz sunucuda yok.'],
    [
      new ProblemError(404, 'Not Found', { code: 'event_not_found' }),
      'Kayıt bulunamadı; silinmiş olabilir.',
    ],
    [new ProblemError(403, 'Forbidden'), 'Bu işlem için yetkin yok.'],
  ])('takes the button away when there is no sample to ask for (%#)', async (refusal, text) => {
    draw.mockRejectedValue(refusal);
    await appearance();
    await userEvent.setup().click(await button());
    expect(await screen.findByText(text)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Örnek bileti gör' })).not.toBeInTheDocument();
  });

  it('drops the drawing when the page is left', async () => {
    let signal: AbortSignal | undefined;
    let finish: (blob: Blob) => void = () => {};
    draw.mockImplementation((_id: string, given: AbortSignal) => {
      signal = given;
      return new Promise<Blob>((resolve) => (finish = resolve));
    });
    const workspace = await appearance();
    await userEvent.setup().click(await button());
    await workspace.openTab(<p>Başka sayfa</p>, '/events/e1/program');
    expect(signal?.aborted).toBe(true);
    await act(async () => finish(pdf));
    expect(open).not.toHaveBeenCalled();
  });
});
