'use client';

import { Button, cn } from '@skylab-kulubu/skylcn-ui';
import { Copy } from 'lucide-react';
import { useEffect, useState } from 'react';
import { PickerDrawer } from '@/components/chrome/PickerDrawer';
import { useEventCopy } from '@/components/scheduling/EventCopyDialog';
import { eventsApi, type CoreEvent } from '@/lib/api/events';
import { eventListSubtitle } from '@/lib/events-view';
import { pickerMatch } from '@/lib/picker';
import { BUTTON_TEXT } from '@/lib/ui/type-scale';

/** Newest first; an undated Event last. */
function byStartDesc(a: CoreEvent, b: CoreEvent) {
  const at = a.startDate ? Date.parse(a.startDate) : NaN;
  const bt = b.startDate ? Date.parse(b.startDate) : NaN;
  return (Number.isNaN(bt) ? -Infinity : bt) - (Number.isNaN(at) ? -Infinity : at);
}

/**
 * "Önceki etkinlikten kopyala" on the new event page: picks an Event the
 * reader may copy (core's capabilities), then the list's "Etkinliği kopyala"
 * dialog; the copy opens its page.
 */
export function CopyFromEarlierEvent({ className }: { className?: string }) {
  const copy = useEventCopy();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [events, setEvents] = useState<CoreEvent[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!open || events) return;
    let cancelled = false;
    setFailed(false);
    eventsApi
      .list(undefined, undefined, { drafts: true })
      .then((rows) => {
        if (!cancelled) setEvents(Array.isArray(rows) ? rows : []);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [open, events]);

  const options = (events ?? [])
    .filter((ev) => copy.canCopy(ev))
    .filter((ev) => pickerMatch(query, ev.name, ev.ownerTeam, ev.location))
    .sort(byStartDesc)
    .map((ev) => ({ id: ev.id, title: ev.name, subtitle: eventListSubtitle(ev) }));

  return (
    <>
      <Button
        type="button"
        variant="ghost"
        className={cn(BUTTON_TEXT, className)}
        onClick={() => setOpen(true)}
      >
        <Copy aria-hidden />
        Önceki etkinlikten kopyala
      </Button>
      <PickerDrawer
        open={open}
        onClose={() => setOpen(false)}
        title="Önceki etkinlikten kopyala"
        query={query}
        onQuery={setQuery}
        placeholder="Etkinlik ara"
        loading={open && events === null && !failed}
        failed={failed}
        options={options}
        emptyMessage="Kopyalanacak etkinlik yok."
        onPick={(id) => {
          const source = events?.find((ev) => ev.id === id);
          if (!source) return;
          setOpen(false);
          copy.askCopy(source);
        }}
      />
      {copy.dialog}
    </>
  );
}
