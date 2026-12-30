import { ProblemError } from '@/lib/api/core';
import { doorQrFailure, staticQrFailure, staticQrWindowText, svgDataUrl } from '@/lib/door-qr';

describe('svgDataUrl', () => {
  it('encodes the markup so it is safe in an image address', () => {
    const url = svgDataUrl('<svg viewBox="0 0 1 1"><path d="M0 0"/></svg>');
    expect(url.startsWith('data:image/svg+xml;charset=utf-8,')).toBe(true);
    expect(url).not.toContain('<');
    expect(decodeURIComponent(url.split(',')[1])).toBe(
      '<svg viewBox="0 0 1 1"><path d="M0 0"/></svg>',
    );
  });
});

describe('doorQrFailure', () => {
  it('hides the QR and retries later when the session is closed', () => {
    const failure = doorQrFailure(
      new ProblemError(403, 'Forbidden', { code: 'session_closed' }),
      15,
    );
    expect(failure).toMatchObject({ hideQr: true, retryAfterSeconds: 30 });
    expect(failure.message).toBe(
      'Oturum şu an açık değil; misafir QR’ı oturumdan 12 saat önce açılır, bitişinden 12 saat sonra kapanır.',
    );
  });

  it('says the event is over and stops, and that a draft is not out yet', () => {
    const closed = (reason: string) =>
      doorQrFailure(
        new ProblemError(403, 'Forbidden', { code: 'session_closed', fields: { reason } }),
        15,
      );
    expect(closed('event_ended')).toEqual({
      message: 'Etkinlik bitti.',
      retryAfterSeconds: null,
      hideQr: true,
    });
    expect(closed('event_not_published')).toMatchObject({
      message: 'Etkinlik henüz yayımlanmadı.',
      retryAfterSeconds: 30,
    });
    expect(closed('event_cancelled').message).toMatch(/^Oturum şu an açık değil;/);
  });

  it('stops for good when the person is not door staff', () => {
    const failure = doorQrFailure(new ProblemError(403, 'Forbidden'), 15);
    expect(failure).toEqual({
      message: 'Bu etkinlikte görevli değilsin.',
      retryAfterSeconds: null,
      hideQr: true,
    });
  });

  it('keeps the QR until it expires and waits a minute when rate limited', () => {
    expect(doorQrFailure(new ProblemError(429, 'Too Many Requests'), 15)).toMatchObject({
      hideQr: false,
      retryAfterSeconds: 60,
    });
  });

  it('keeps the QR and tries again on the refresh interval for any other failure', () => {
    expect(doorQrFailure(new Error('network'), 15)).toEqual({
      message: 'QR yenilenemedi.',
      retryAfterSeconds: 15,
      hideQr: false,
    });
  });
});

describe('staticQrWindowText', () => {
  it("says the session window in Istanbul's time", () => {
    expect(staticQrWindowText('2026-11-26T20:30:00Z', '2026-11-27T22:15:00Z')).toBe(
      'Geçerli: 26 Kas 23:30 – 28 Kas 01:15',
    );
  });

  it('says nothing without both ends', () => {
    expect(staticQrWindowText(undefined, '2026-11-27T22:15:00Z')).toBe('');
    expect(staticQrWindowText('nope', '2026-11-27T22:15:00Z')).toBe('');
  });
});

describe('staticQrFailure', () => {
  it("names core's refusals", () => {
    expect(
      staticQrFailure(new ProblemError(400, 'Bad Request', { code: 'door_qr_static_off' })),
    ).toBe('Sabit QR kapalı.');
    expect(staticQrFailure(new ProblemError(403, 'Forbidden', { code: 'session_closed' }))).toBe(
      'Oturum iptal edilmiş.',
    );
    const closed = (reason: string) =>
      staticQrFailure(
        new ProblemError(403, 'Forbidden', { code: 'session_closed', fields: { reason } }),
      );
    expect(closed('event_ended')).toBe('Etkinlik bitti.');
    expect(closed('event_not_published')).toBe('Etkinlik henüz yayımlanmadı.');
    expect(closed('event_cancelled')).toBe('Oturum iptal edilmiş.');
    expect(staticQrFailure(new ProblemError(403, 'Forbidden'))).toBe(
      'Bu etkinlikte görevli değilsin.',
    );
    expect(staticQrFailure(new Error('network'))).toBe('Sabit QR alınamadı.');
  });
});
