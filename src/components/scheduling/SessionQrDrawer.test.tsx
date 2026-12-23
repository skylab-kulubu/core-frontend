import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { SessionQrDrawer } from '@/components/scheduling/SessionQrDrawer';
import type { SessionQrMode } from '@/lib/api/tickets';

let mockMode: SessionQrMode = 'open';
jest.mock('@/components/scheduling/AttendanceQr', () => ({
  AttendanceQr: function MockQr({ onMode }: { onMode: (mode: SessionQrMode) => void }) {
    React.useEffect(() => onMode(mockMode), [onMode]);
    return null;
  },
}));
jest.mock('@/components/scheduling/StaticSessionQr', () => ({ StaticSessionQr: () => null }));
jest.mock('@/components/chrome/QrPreview', () => ({ QrPreview: () => <p>basılı</p> }));

const session = {
  id: 's1',
  eventDayId: 'd1',
  title: 'Açılış',
  speakerName: 'Ada',
  orderIndex: 0,
  sessionType: 'PANEL',
};

function show(onDisplays?: () => void) {
  const onClose = jest.fn();
  render(
    <SessionQrDrawer
      session={session}
      sessions={[session]}
      canDesk
      onClose={onClose}
      onDisplays={onDisplays}
    />,
  );
  return onClose;
}

it('keeps the printed QR while core takes it', () => {
  mockMode = 'open';
  show(jest.fn());
  expect(screen.getByText('basılı')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Yoklama ekranı' })).not.toBeInTheDocument();
});

it('offers Yoklama ekranı in the printed QR’s place once core takes it no more', async () => {
  mockMode = 'qr';
  const onDisplays = jest.fn();
  const onClose = show(onDisplays);
  expect(screen.queryByText('basılı')).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Yoklama ekranı' }));
  expect(onClose).toHaveBeenCalled();
  expect(onDisplays).toHaveBeenCalled();
});

it('only says so with a core that has no Yoklama ekranı', () => {
  mockMode = 'qr';
  show();
  expect(screen.getByText(/artık yoklama yazmaz/)).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Yoklama ekranı' })).not.toBeInTheDocument();
});
