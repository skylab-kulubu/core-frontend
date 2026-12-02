import { act, fireEvent, render, screen } from '@testing-library/react';
import React, { useState } from 'react';
import {
  AttendanceScreen,
  CodeBlock,
  useMeetingCode,
  type CodeState,
} from '@/components/workspace/AttendanceScreen';
import { workspacesApi, type MeetingCode } from '@/lib/api/workspaces';

jest.mock('@/lib/api/workspaces', () => ({
  ...jest.requireActual('@/lib/api/workspaces'),
  workspacesApi: { code: jest.fn() },
}));

const api = workspacesApi as jest.Mocked<typeof workspacesApi>;

const code = (digits: string, secondsLeft: number): MeetingCode => ({
  meetingId: 'm1',
  code: digits,
  slotSeconds: 30,
  validUntil: '',
  secondsLeft,
});

function Card() {
  return <CodeBlock state={useMeetingCode('airlab', 'm1', true)} />;
}

/** Lets the timers run and the reads they start answer. */
async function pass(ms: number) {
  await act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });
}

describe('the code card', () => {
  beforeEach(() => {
    jest.useFakeTimers({ now: new Date('2026-12-01T15:03:00Z') });
    jest.clearAllMocks();
  });
  afterEach(() => jest.useRealTimers());

  it('reads the next code as the slot turns, counting down meanwhile', async () => {
    api.code.mockResolvedValueOnce(code('482913', 5)).mockResolvedValueOnce(code('115620', 30));
    render(<Card />);
    await pass(0);
    expect(screen.getByText('482 913')).toBeInTheDocument();
    expect(screen.getByText('5 sn sonra değişir')).toBeInTheDocument();
    await pass(2_000);
    expect(screen.getByText('3 sn sonra değişir')).toBeInTheDocument();
    await pass(3_300);
    expect(api.code).toHaveBeenCalledTimes(2);
    expect(screen.getByText('115 620')).toBeInTheDocument();
    expect(screen.queryByText('482 913')).not.toBeInTheDocument();
  });

  it('reads again as soon as the tab is shown', async () => {
    api.code.mockResolvedValue(code('482913', 20));
    render(<Card />);
    await pass(0);
    expect(api.code).toHaveBeenCalledTimes(1);
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await pass(0);
    expect(api.code).toHaveBeenCalledTimes(2);
  });

  it('takes the code away once its slot passed without a new one, and says so', async () => {
    api.code.mockResolvedValueOnce(code('482913', 5)).mockRejectedValue(new Error('down'));
    render(<Card />);
    await pass(0);
    expect(screen.getByText('482 913')).toBeInTheDocument();
    // The slot turns; the read fails: for a moment the code stays, marked
    await pass(5_500);
    expect(screen.getByText(/bağlantı sorunu/)).toBeInTheDocument();
    // Past the grace the room no longer sees a code it would type in vain
    await pass(4_000);
    expect(screen.queryByText('482 913')).not.toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Yeni kod alınamadı');
    expect(screen.queryByRole('img', { name: 'Yoklama QR kodu' })).not.toBeInTheDocument();
  });
});

describe('the projector’s screen', () => {
  const state: CodeState = {
    code: code('482913', 18),
    secondsLeft: 18,
    failed: false,
    stale: false,
  };

  function Page({ onClose }: { onClose?: () => void }) {
    const [open, setOpen] = useState(false);
    return (
      <>
        <button type="button" onClick={() => setOpen(true)}>
          Yoklama ekranı
        </button>
        {open ? (
          <AttendanceScreen
            heading="AIR LAB · Haftalık toplantı"
            state={state}
            came={14}
            expected={21}
            onClose={() => {
              onClose?.();
              setOpen(false);
            }}
          />
        ) : null}
      </>
    );
  }

  afterEach(() => {
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, value: null });
    delete (HTMLElement.prototype as Partial<HTMLElement>).requestFullscreen;
  });

  it('closes on Esc and gives the focus back to the command that opened it', () => {
    render(<Page />);
    const opener = screen.getByRole('button', { name: 'Yoklama ekranı' });
    opener.focus();
    fireEvent.click(opener);
    const dialog = screen.getByRole('dialog', { name: 'Yoklama ekranı' });
    expect(dialog).toHaveFocus();
    expect(screen.getByText('14 / 21 kişi yoklama verdi')).toBeInTheDocument();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
  });

  it('keeps the page under it out of reach while it is open', () => {
    const { container } = render(<Page />);
    fireEvent.click(screen.getByRole('button', { name: 'Yoklama ekranı' }));
    // The page's root is inert: Tab and clicks stay in the screen
    expect(container.inert).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Kapat' }));
    expect(container.inert).toBeFalsy();
  });

  it('closes when the browser leaves full screen (its own Esc)', async () => {
    let full: Element | null = null;
    Object.defineProperty(document, 'fullscreenElement', {
      configurable: true,
      get: () => full,
    });
    // The browser says it went full screen a moment after the request, as it does
    HTMLElement.prototype.requestFullscreen = () =>
      Promise.resolve().then(() => {
        full = document.querySelector('[role="dialog"]');
        document.dispatchEvent(new Event('fullscreenchange'));
      });
    const onClose = jest.fn();
    render(<Page onClose={onClose} />);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Yoklama ekranı' }));
    });
    expect(full).not.toBeNull();
    expect(onClose).not.toHaveBeenCalled();
    act(() => {
      full = null;
      document.dispatchEvent(new Event('fullscreenchange'));
    });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
