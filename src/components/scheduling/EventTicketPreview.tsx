'use client';

import { Button } from '@skylab-kulubu/skylcn-ui';
import { Eye } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useEventWorkspace } from '@/components/scheduling/EventWorkspace';
import { ProblemError } from '@/lib/api/core';
import { ticketPreviewApi } from '@/lib/api/ticket-preview';
import { coreProblemMessage } from '@/lib/core-problems';
import { EVENT_CARDS } from '@/lib/event-workspace';
import { BUTTON_TEXT, TEXT_SECONDARY } from '@/lib/ui/type-scale';

/** The cards whose fields the ticket prints: the sample shows them only once saved. */
const TICKET_CARDS = [EVENT_CARDS.theme, EVENT_CARDS.ticket, EVENT_CARDS.ticketImage];

/** Why there is no sample to ask for; null for a failure that may pass. */
function refusal(cause: unknown): string | null {
  if (!(cause instanceof ProblemError)) return null;
  // An older core has no such route and answers 404 without a code
  if (cause.status === 404 && !cause.code) return 'Örnek bilet henüz sunucuda yok.';
  return cause.status === 403 || cause.status === 404
    ? coreProblemMessage(cause, 'Örnek bilet açılamıyor.')
    : null;
}

/** Opens the PDF in a new tab, or downloads it where the browser takes the tab for a pop-up. */
function show(pdf: Blob) {
  const url = URL.createObjectURL(pdf);
  const tab = window.open(url, '_blank');
  if (tab) {
    tab.opener = null;
  } else {
    const link = document.createElement('a');
    link.href = url;
    link.download = 'ornek-bilet.pdf';
    document.body.appendChild(link);
    link.click();
    link.remove();
  }
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/**
 * "Örnek bileti gör": the event's PDF ticket with a sample holder. core draws the saved event, so
 * it waits while a card the ticket prints holds a change; leaving the page drops a running one.
 */
export function EventTicketPreview() {
  const { event, editor } = useEventWorkspace();
  const [drawing, setDrawing] = useState(false);
  const [error, setError] = useState('');
  const [refused, setRefused] = useState('');
  const running = useRef<AbortController | null>(null);
  useEffect(() => () => running.current?.abort(), []);
  const unsaved = TICKET_CARDS.some((card) => editor.dirtyCards.has(card));

  async function draw() {
    if (running.current) return;
    const call = new AbortController();
    running.current = call;
    setDrawing(true);
    setError('');
    try {
      const pdf = await ticketPreviewApi.draw(event.id, call.signal);
      if (!call.signal.aborted) show(pdf);
    } catch (cause) {
      if (call.signal.aborted) return;
      const final = refusal(cause);
      if (final) setRefused(final);
      else setError(coreProblemMessage(cause, 'Örnek bilet açılamadı.'));
    } finally {
      running.current = null;
      if (!call.signal.aborted) setDrawing(false);
    }
  }

  if (refused) {
    return (
      <p role="alert" className={`text-muted-foreground ${TEXT_SECONDARY}`}>
        {refused}
      </p>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2" data-slot="ticket-preview">
      <Button
        type="button"
        variant="outline"
        className={BUTTON_TEXT}
        disabled={drawing || unsaved}
        aria-describedby={unsaved ? 'ornek-bilet-ipucu' : undefined}
        onClick={() => void draw()}
      >
        <Eye aria-hidden />
        {drawing ? 'Çiziliyor…' : 'Örnek bileti gör'}
      </Button>
      {unsaved ? (
        <span id="ornek-bilet-ipucu" className={`text-subtle-foreground ${TEXT_SECONDARY}`}>
          Önce kaydet: örnek, kayıtlı hâliyle çizilir.
        </span>
      ) : null}
      {error ? (
        <p role="alert" className={`text-destructive w-full ${TEXT_SECONDARY}`}>
          {error}
        </p>
      ) : null}
    </div>
  );
}
