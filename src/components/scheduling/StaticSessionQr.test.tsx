import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { StaticSessionQr } from '@/components/scheduling/StaticSessionQr';
import { ProblemError } from '@/lib/api/core';
import { saveBlob } from '@/lib/api/exports';
import { ticketsApi } from '@/lib/api/tickets';
import { qrPngBlob } from '@/lib/qr-png';

jest.mock('@/lib/api/tickets', () => ({
  ticketsApi: { createDoorQr: jest.fn() },
}));
jest.mock('@/lib/qr-png', () => ({ qrPngBlob: jest.fn() }));
jest.mock('@/lib/api/exports', () => ({ saveBlob: jest.fn() }));

const createDoorQr = ticketsApi.createDoorQr as jest.Mock;

const staticQr = {
  token: 'v1.s.abc',
  url: 'https://yildizskylab.com/kapi/s1?dq=v1.s.abc',
  svg: '<svg id="static"/>',
  use: 'static',
  maxUses: 0,
  sessionQrMode: 'open',
  sessionId: 's1',
  eventId: 'e1',
  issuedAt: '2026-11-26T15:00:00Z',
  expiresAt: '2026-11-27T21:00:00Z',
  refreshAfterSeconds: 0,
  validFrom: '2026-11-26T20:30:00Z',
  validUntil: '2026-11-27T21:00:00Z',
};

beforeEach(() => {
  createDoorQr.mockReset();
  (qrPngBlob as jest.Mock).mockReset();
  (saveBlob as jest.Mock).mockReset();
});

describe('StaticSessionQr', () => {
  it('asks core for the static QR only when asked, and shows when it is valid', async () => {
    createDoorQr.mockResolvedValue(staticQr);
    const user = userEvent.setup();
    render(<StaticSessionQr sessionId="s1" title="Açılış" />);
    expect(createDoorQr).not.toHaveBeenCalled();
    expect(screen.getByText('Sabit QR (yazdır/ekran)')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Sabit QR’ı göster' }));
    const img = await screen.findByAltText("Oturumun sabit yoklama QR'ı");
    expect(createDoorQr).toHaveBeenCalledWith('s1', 'static');
    expect(img.getAttribute('src')).toContain(encodeURIComponent('<svg id="static"/>'));
    expect(screen.getByText('Geçerli: 26 Kas 23:30 – 28 Kas 00:00')).toBeInTheDocument();
    expect(screen.getByText(/Canlı yayına koyma/)).toBeInTheDocument();
  });

  it('goes full screen and saves a PNG named after the session', async () => {
    createDoorQr.mockResolvedValue(staticQr);
    const blob = new Blob(['png']);
    (qrPngBlob as jest.Mock).mockResolvedValue(blob);
    const requestFullscreen = jest.fn().mockResolvedValue(undefined);
    Object.defineProperty(HTMLElement.prototype, 'requestFullscreen', {
      configurable: true,
      value: requestFullscreen,
    });
    const user = userEvent.setup();
    render(<StaticSessionQr sessionId="s1" title="Açılış" />);
    await user.click(screen.getByRole('button', { name: 'Sabit QR’ı göster' }));
    await screen.findByAltText("Oturumun sabit yoklama QR'ı");
    await user.click(screen.getByRole('button', { name: 'Tam ekran' }));
    expect(requestFullscreen).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole('button', { name: 'PNG indir' }));
    expect(qrPngBlob).toHaveBeenCalledWith('<svg id="static"/>', 'Açılış');
    expect(saveBlob).toHaveBeenCalledWith(blob, 'oturum-Açılış-sabit.png');
  });

  it('stays in the drawer when another QR leaves full screen before it is shown', async () => {
    createDoorQr.mockResolvedValue(staticQr);
    const user = userEvent.setup();
    render(<StaticSessionQr sessionId="s1" title="Açılış" />);
    // The rotating QR above has just left full screen.
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => null });
    act(() => {
      document.dispatchEvent(new Event('fullscreenchange'));
    });
    await user.click(screen.getByRole('button', { name: 'Sabit QR’ı göster' }));
    const img = await screen.findByAltText("Oturumun sabit yoklama QR'ı");
    expect(img.className).toContain('w-80');
    expect(screen.queryByText('Yoklama için telefonunun kamerasıyla okut')).toBeNull();
  });

  it('names its session, and once shown follows a new session in place', async () => {
    createDoorQr.mockImplementation(async (id: string) => ({
      ...staticQr,
      sessionId: id,
      svg: `<svg id="${id}"/>`,
    }));
    const user = userEvent.setup();
    const { rerender } = render(<StaticSessionQr sessionId="s1" title="Açılış" />);
    expect(screen.getByText('Oturum: Açılış')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Sabit QR’ı göster' }));
    expect(
      (await screen.findByAltText("Oturumun sabit yoklama QR'ı")).getAttribute('src'),
    ).toContain(encodeURIComponent('<svg id="s1"/>'));

    rerender(<StaticSessionQr sessionId="s2" title="1. Oturum" />);
    expect(await screen.findByText('Oturum: 1. Oturum')).toBeInTheDocument();
    expect(createDoorQr).toHaveBeenLastCalledWith('s2', 'static');
    expect(screen.getByAltText("Oturumun sabit yoklama QR'ı").getAttribute('src')).toContain(
      encodeURIComponent('<svg id="s2"/>'),
    );
    expect(screen.queryByRole('button', { name: 'Sabit QR’ı göster' })).toBeNull();
  });

  it('does not fetch for a new session until asked', () => {
    const { rerender } = render(<StaticSessionQr sessionId="s1" title="Açılış" />);
    rerender(<StaticSessionQr sessionId="s2" title="1. Oturum" />);
    expect(createDoorQr).not.toHaveBeenCalled();
    expect(screen.getByText('Oturum: 1. Oturum')).toBeInTheDocument();
  });

  it('says why core gave none', async () => {
    createDoorQr.mockRejectedValue(
      new ProblemError(400, 'Bad Request', { code: 'session_times_required' }),
    );
    const user = userEvent.setup();
    render(<StaticSessionQr sessionId="s1" title="Açılış" />);
    await user.click(screen.getByRole('button', { name: 'Sabit QR’ı göster' }));
    expect(
      await screen.findByText('Sabit QR için oturumun başlangıç ve bitiş saati olmalı.'),
    ).toBeInTheDocument();
    expect(screen.queryByAltText("Oturumun sabit yoklama QR'ı")).toBeNull();
  });
});
