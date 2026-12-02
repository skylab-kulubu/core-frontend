'use client';

import { Button, cn } from '@skylab-kulubu/skylcn-ui';
import { X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CodeQr } from '@/components/workspace/CodeQr';
import { workspacesApi, type MeetingCode } from '@/lib/api/workspaces';
import { checkInUrl, formatCode } from '@/lib/team-workspace';
import { useBackgroundInert } from '@/lib/ui/use-background-inert';
import { BUTTON_TEXT } from '@/lib/ui/type-scale';

/** After a failed read, the next one this soon (the code before stays valid one more slot). */
const RETRY_MS = 3_000;
/** A read a little after the slot turns, so core answers the new code. */
const TURN_MS = 250;
/**
 * How long past its slot a code may stay on screen while the next read is on its way. Past it
 * the code is taken away: the room would type a code that is turning stale (core takes the slot
 * before for one more slot only) and get code_expired.
 */
export const STALE_AFTER_MS = 3_000;

export type CodeState = {
  code: MeetingCode | null;
  /** Whole seconds until the code shown turns. */
  secondsLeft: number;
  failed: boolean;
  /** The slot of the last code read has passed and no new code came: it is not shown. */
  stale: boolean;
};

/**
 * The meeting's six digits while its attendance is open (core GET …/code, managers only): read
 * again as each 30-second slot turns, counted down in between. A hidden tab reads again as soon
 * as it is shown.
 */
export function useMeetingCode(teamId: string, meetingId: string, enabled: boolean): CodeState {
  const [code, setCode] = useState<MeetingCode | null>(null);
  const [readAt, setReadAt] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const [failed, setFailed] = useState(false);
  const [round, setRound] = useState(0);

  useEffect(() => {
    if (!enabled) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    workspacesApi
      .code(teamId, meetingId)
      .then((answer) => {
        if (!live) return;
        setCode(answer);
        setReadAt(Date.now());
        setNow(Date.now());
        setFailed(false);
        timer = setTimeout(() => setRound((n) => n + 1), answer.secondsLeft * 1000 + TURN_MS);
      })
      .catch(() => {
        if (!live) return;
        setFailed(true);
        timer = setTimeout(() => setRound((n) => n + 1), RETRY_MS);
      });
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [teamId, meetingId, enabled, round]);

  useEffect(() => {
    if (!enabled) return;
    const tick = setInterval(() => setNow(Date.now()), 1000);
    const onShow = () => {
      if (document.visibilityState === 'visible') setRound((n) => n + 1);
    };
    document.addEventListener('visibilitychange', onShow);
    return () => {
      clearInterval(tick);
      document.removeEventListener('visibilitychange', onShow);
    };
  }, [enabled]);

  const secondsLeft = code ? Math.max(0, Math.ceil(code.secondsLeft - (now - readAt) / 1000)) : 0;
  const stale = Boolean(code && now - readAt > code.secondsLeft * 1000 + STALE_AFTER_MS);
  return { code, secondsLeft, failed, stale };
}

/** The panel's address for the QR: where this page is served. */
function panelOrigin(): string {
  return typeof window === 'undefined' ? '' : window.location.origin;
}

/** The code, its QR and the seconds left, as the meeting page's card shows them. */
export function CodeBlock({
  state,
  size = 'card',
}: {
  state: CodeState;
  size?: 'card' | 'screen';
}) {
  const { code, secondsLeft, failed, stale } = state;
  const screen = size === 'screen';
  if (!code || stale) {
    return (
      <p
        role={stale || failed ? 'alert' : undefined}
        className={cn(
          stale || failed ? 'text-warning' : 'text-muted-foreground',
          screen ? 'text-xl' : 'text-sm',
        )}
      >
        {stale
          ? 'Yeni kod alınamadı; yeniden deneniyor. Bağlantıyı denetle.'
          : failed
            ? 'Kod alınamadı; yeniden deneniyor.'
            : 'Kod alınıyor…'}
      </p>
    );
  }
  const slot = code.slotSeconds || 30;
  return (
    <div className={cn('flex items-center', screen ? 'flex-wrap justify-center gap-16' : 'gap-4')}>
      <div className={cn('min-w-0', screen ? 'text-center' : 'flex-1')}>
        <p
          className={cn(
            'text-foreground-strong font-mono tabular-nums',
            screen
              ? 'text-[clamp(64px,10vw,140px)]/none font-semibold tracking-[0.12em]'
              : 'text-[34px]/10 tracking-[0.18em]',
          )}
          aria-live="polite"
        >
          {formatCode(code.code)}
        </p>
        {screen ? (
          <div
            className="bg-muted mx-auto mt-6 h-2 w-80 max-w-full overflow-hidden rounded-full"
            role="progressbar"
            aria-label="Kodun kalan süresi"
            aria-valuemin={0}
            aria-valuemax={slot}
            aria-valuenow={secondsLeft}
          >
            <div
              className="bg-skylab-400 h-full rounded-full transition-[width] duration-1000 ease-linear"
              style={{ width: `${Math.min(100, (secondsLeft / slot) * 100)}%` }}
            />
          </div>
        ) : null}
        <p className={cn('text-muted-foreground', screen ? 'mt-3 text-xl' : 'text-[13px]/5')}>
          {secondsLeft} sn sonra {screen ? 'yeni kod' : 'değişir'}
          {failed ? ' · bağlantı sorunu' : ''}
        </p>
      </div>
      <div className={cn('shrink-0 rounded-2xl bg-white', screen ? 'p-4' : 'rounded-md p-1')}>
        <CodeQr
          value={checkInUrl(panelOrigin(), code.code)}
          label="Yoklama QR kodu"
          className={screen ? 'size-56' : 'size-16'}
        />
      </div>
    </div>
  );
}

/**
 * The projector's view of a meeting's attendance: dark, the code large, its QR, the seconds
 * left and how many have checked in, over the whole window (and the browser's full screen when
 * it allows). The leader opens it with their own session; there is no link without sign-in.
 */
export function AttendanceScreen({
  heading,
  state,
  came,
  expected,
  onClose,
}: {
  heading: string;
  state: CodeState;
  came: number;
  expected: number;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  // The page draws again every second (the countdown): full screen is asked for once, on opening
  const close = useRef(onClose);
  const fullOnce = useRef(false);
  useEffect(() => {
    close.current = onClose;
  }, [onClose]);
  // A modal: the page under it takes no focus or clicks (Tab stays in the screen)
  useBackgroundInert(true, ref);

  useEffect(() => {
    const node = ref.current;
    // Focus goes back where it was (the "Yoklama ekranı" command) once the screen closes
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    node?.focus();
    // The browser may refuse full screen (no gesture, an iframe): the overlay still covers the page
    node?.requestFullscreen?.().catch(() => undefined);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close.current();
    };
    // Leaving the browser's full screen (its own Esc) closes the screen too
    const onFullscreen = () => {
      if (!document.fullscreenElement && fullOnce.current) close.current();
      if (document.fullscreenElement) fullOnce.current = true;
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('fullscreenchange', onFullscreen);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('fullscreenchange', onFullscreen);
      if (document.fullscreenElement) void document.exitFullscreen?.().catch(() => undefined);
      opener?.focus();
    };
  }, []);

  if (typeof document === 'undefined') return null;
  return createPortal(
    <div
      ref={ref}
      role="dialog"
      aria-modal="true"
      aria-label="Yoklama ekranı"
      tabIndex={-1}
      data-theme="dark"
      className="bg-background fixed inset-0 z-[100] flex flex-col items-center justify-center gap-10 overflow-auto p-10 outline-hidden"
    >
      <Button
        variant="ghost"
        size="sm"
        className={cn(BUTTON_TEXT, 'absolute top-4 right-4')}
        onClick={onClose}
      >
        <X aria-hidden />
        Kapat
      </Button>
      <div className="text-center">
        <p className="text-muted-foreground text-lg">{heading}</p>
        <h2 className="text-foreground-strong mt-2 text-3xl font-semibold">Yoklama</h2>
      </div>
      <CodeBlock state={state} size="screen" />
      <div className="text-center">
        <p className="text-foreground text-2xl">
          Panel’de <span className="font-semibold">İşlerim › Yoklama kodu</span> alanına yaz ya da
          QR’ı okut
        </p>
        <p className="text-muted-foreground mt-3 text-xl tabular-nums">
          {came} / {expected} kişi yoklama verdi
        </p>
      </div>
    </div>,
    document.body,
  );
}
