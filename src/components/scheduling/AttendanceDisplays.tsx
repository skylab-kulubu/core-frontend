'use client';

import { Button, Notice, buttonVariants, cn } from '@skylab-kulubu/skylcn-ui';
import { Copy, ExternalLink } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Drawer } from '@/components/chrome/Drawer';
import { Field } from '@/components/chrome/Field';
import { FieldLabel } from '@/components/chrome/FieldLabel';
import { LoadError } from '@/components/chrome/LoadError';
import { SaveButton } from '@/components/chrome/SaveButton';
import { Select } from '@/components/chrome/Select';
import { StatusChip } from '@/components/chrome/StatusChip';
import {
  attendanceDisplaysApi,
  type AttendanceDisplay,
  type CreatedAttendanceDisplay,
} from '@/lib/api/attendance-displays';
import type { EventSession } from '@/lib/api/sessions';
import {
  canPinDisplay,
  DISPLAY_LABEL_MAX,
  DISPLAY_STATES,
  DISPLAY_TTLS,
  displayCreateFailure,
  displaysAbsent,
} from '@/lib/attendance-displays';
import { BUTTON_TEXT, TEXT_SECONDARY } from '@/lib/ui/type-scale';
import { useConfirm } from '@/lib/ui/use-confirm';
import { useNotify } from '@/lib/ui/use-notify';
import { formatWhen } from '@/lib/user-account';

/** What closing the drawer would lose: typed fields, or a new link's address nobody took. */
type Unsaved = 'fields' | 'address' | null;

type Links = { kind: 'off' } | { kind: 'failed' } | { kind: 'ready'; items: AttendanceDisplay[] };

/**
 * Yoklama ekranı: links that show the rotating attendance QR on the hall's screen without a
 * sign-in (core docs/attendance-display.md). `shown` is false until core answers and while it has
 * no such feature, so the page draws no button for it; `open` starts on a session's row or on
 * none; `drawer` is rendered once.
 */
export function useAttendanceDisplays({
  eventId,
  sessions,
  canRead,
  canWrite,
  createBlock = null,
}: {
  eventId: string;
  sessions: readonly EventSession[];
  /** Who works the door or reads the event's tickets. */
  canRead: boolean;
  /** Who works the door: makes links and, on a closed event too, revokes them. */
  canWrite: boolean;
  /** Why no link can be made now; the open ones can still be revoked. */
  createBlock?: string | null;
}): { shown: boolean; open: (session?: EventSession) => void; drawer: ReactNode } {
  const [links, setLinks] = useState<Links>({ kind: 'off' });
  const [openOn, setOpenOn] = useState<{ sessionId: string } | null>(null);
  const [unsaved, setUnsaved] = useState<Unsaved>(null);
  // A late answer of an earlier read does not take a newer one's place
  const reads = useRef(0);

  const load = useCallback(async () => {
    const read = ++reads.current;
    let next: Links;
    try {
      const { items } = await attendanceDisplaysApi.list(eventId);
      next = Array.isArray(items) ? { kind: 'ready', items } : { kind: 'off' };
    } catch (error) {
      next = { kind: displaysAbsent(error) ? 'off' : 'failed' };
    }
    if (read === reads.current) setLinks(next);
  }, [eventId]);

  useEffect(() => {
    if (canRead) void load();
    return () => {
      reads.current += 1;
      setLinks({ kind: 'off' });
    };
  }, [canRead, load]);

  const close = () => {
    setOpenOn(null);
    setUnsaved(null);
  };

  return {
    // An open drawer stays, and says so, when core stops answering the list
    shown: links.kind !== 'off' || openOn !== null,
    open: (session) => {
      setOpenOn({ sessionId: session && canPinDisplay(session) ? session.id : '' });
      void load();
    },
    drawer: (
      <Drawer
        open={openOn !== null}
        onClose={close}
        title="Yoklama ekranı"
        dirty={unsaved !== null}
        dirtyQuestion={
          unsaved === 'address'
            ? {
                title: 'Adres kopyalanmadı ve bir daha gösterilmez. Kapatılsın mı?',
                actionLabel: 'Kapat',
              }
            : undefined
        }
      >
        {openOn ? (
          <div className="space-y-6">
            <Notice
              tone="warning"
              title="Bu bağlantıyı açan herkes yoklama QR’ını görür. Canlı yayın sahnesine koyma, yalnız salondaki ekrana ver."
            />
            {canWrite ? (
              <CreateLink
                eventId={eventId}
                sessions={sessions}
                sessionId={openOn.sessionId}
                block={createBlock}
                onUnsaved={setUnsaved}
                onCreated={load}
              />
            ) : null}
            <OpenLinks eventId={eventId} links={links} canRevoke={canWrite} onReload={load} />
          </div>
        ) : null}
      </Drawer>
    ),
  };
}

/** The new link's fields, then its address: it is shown here, this once. */
function CreateLink({
  eventId,
  sessions,
  sessionId,
  block,
  onUnsaved,
  onCreated,
}: {
  eventId: string;
  sessions: readonly EventSession[];
  sessionId: string;
  block: string | null;
  onUnsaved: (unsaved: Unsaved) => void;
  onCreated: () => Promise<void>;
}) {
  const [label, setLabel] = useState('');
  const [pinned, setPinned] = useState(sessionId);
  const [ttl, setTtl] = useState<number>(DISPLAY_TTLS[0]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<CreatedAttendanceDisplay | null>(null);
  // The address was copied or previewed: closing loses nothing
  const [taken, setTaken] = useState(false);
  const address = useRef<HTMLDivElement>(null);
  // Closed while core was still making the link: it is in the list, with nothing here to lose
  const gone = useRef(false);
  const notify = useNotify();

  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
    };
  }, []);

  // The form went away with its button: the new address takes the focus, and is read out
  useEffect(() => {
    if (created) address.current?.querySelector('input')?.focus();
  }, [created]);

  if (created) {
    const take = () => {
      setTaken(true);
      onUnsaved(null);
    };
    const copy = async () => {
      try {
        await navigator.clipboard.writeText(created.url);
        take();
        setError(null);
        notify.success('Bağlantı kopyalandı');
      } catch {
        setError('Bağlantı kopyalanamadı; adresi seçip kopyala.');
      }
    };
    return (
      <section aria-label="Yeni bağlantı" className="space-y-3">
        <h3 className="text-sm font-medium">{created.label}</h3>
        <div ref={address}>
          <label className="block space-y-1">
            <FieldLabel>Adres</FieldLabel>
            <Field
              readOnly
              value={created.url}
              onFocus={(e) => e.currentTarget.select()}
              onCopy={take}
            />
          </label>
        </div>
        <p className={`text-secondary-foreground ${TEXT_SECONDARY}`}>
          Adres yalnız şimdi görünür. Kaybolursa bağlantıyı iptal edip yenisini oluştur.
        </p>
        <p className={`text-secondary-foreground ${TEXT_SECONDARY}`}>
          Bir bağlantı en çok 5 ekranda açılır; önizleme de sayılır.
        </p>
        <div className="flex flex-wrap gap-2">
          <SaveButton type="button" onClick={() => void copy()}>
            <Copy aria-hidden />
            Kopyala
          </SaveButton>
          <a
            href={created.url}
            target="_blank"
            rel="noopener noreferrer"
            onClick={take}
            className={cn(buttonVariants({ variant: 'outline' }), BUTTON_TEXT)}
          >
            <ExternalLink aria-hidden />
            Önizle
          </a>
          {taken ? (
            <Button
              type="button"
              variant="ghost"
              className={BUTTON_TEXT}
              onClick={() => {
                setCreated(null);
                setTaken(false);
                setError(null);
              }}
            >
              Yeni bağlantı
            </Button>
          ) : null}
        </div>
        {error ? (
          <p role="alert" className="text-destructive text-sm">
            {error}
          </p>
        ) : null}
      </section>
    );
  }

  if (block) return <p className="text-secondary-foreground text-sm">{block}</p>;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    if (!label.trim()) {
      setError('Ad gerekli.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const link = await attendanceDisplaysApi.create(eventId, {
        label: label.trim(),
        ...(pinned ? { sessionId: pinned } : {}),
        ttlSeconds: ttl,
      });
      void onCreated();
      if (gone.current) return;
      setCreated(link);
      setLabel('');
      onUnsaved('address');
    } catch (cause) {
      setError(displayCreateFailure(cause));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form aria-label="Yeni bağlantı" className="space-y-3" noValidate onSubmit={submit}>
      <label className="block space-y-1">
        <FieldLabel>Ad</FieldLabel>
        <Field
          value={label}
          maxLength={DISPLAY_LABEL_MAX}
          placeholder="Oditoryum perdesi"
          onChange={(e) => {
            setLabel(e.target.value);
            onUnsaved(e.target.value.trim() ? 'fields' : null);
          }}
        />
      </label>
      <label className="block space-y-1">
        <FieldLabel>Oturum</FieldLabel>
        <Select value={pinned} onChange={(e) => setPinned(e.target.value)}>
          <option value="">Otomatik (saate göre)</option>
          {sessions
            .filter((session) => !session.cancelled)
            .map((session) => (
              <option key={session.id} value={session.id} disabled={!canPinDisplay(session)}>
                {canPinDisplay(session) ? session.title : `${session.title} (saati yok)`}
              </option>
            ))}
        </Select>
      </label>
      <label className="block space-y-1">
        <FieldLabel>QR süresi</FieldLabel>
        <Select value={ttl} onChange={(e) => setTtl(Number(e.target.value))}>
          {DISPLAY_TTLS.map((seconds) => (
            <option key={seconds} value={seconds}>
              {seconds} saniye
            </option>
          ))}
        </Select>
        <span className={`text-secondary-foreground block ${TEXT_SECONDARY}`}>
          Görüntü salona gecikmeli ulaşıyorsa uzat.
        </span>
      </label>
      {error ? (
        <p role="alert" className="text-destructive text-sm">
          {error}
        </p>
      ) : null}
      <SaveButton disabled={busy}>{busy ? 'Oluşturuluyor…' : 'Bağlantı oluştur'}</SaveButton>
    </form>
  );
}

/** The links not revoked, with who made each; İptal et for who works the door. */
function OpenLinks({
  eventId,
  links,
  canRevoke,
  onReload,
}: {
  eventId: string;
  links: Links;
  canRevoke: boolean;
  onReload: () => Promise<void>;
}) {
  const [confirm, dialog] = useConfirm();
  const notify = useNotify();
  const open = links.kind === 'ready' ? links.items.filter((row) => row.state !== 'revoked') : [];

  const revoke = (link: AttendanceDisplay) =>
    confirm({
      title: `"${link.label}" bağlantısı iptal edilsin mi?`,
      description: 'Bu bağlantıyı açık tutan ekranlarda QR kalkar. Geri alınamaz.',
      actionLabel: 'İptal et',
      failure: 'Bağlantı iptal edilemedi.',
      onConfirm: async () => {
        await attendanceDisplaysApi.revoke(eventId, link.id);
        notify.success('Bağlantı iptal edildi');
        await onReload();
      },
    });

  return (
    <section aria-label="Açık bağlantılar" className="space-y-3">
      <h3 className="text-sm font-medium">Açık bağlantılar</h3>
      {links.kind === 'off' ? (
        <LoadError title="Bağlantılar okunamıyor" onRetry={onReload} />
      ) : links.kind === 'failed' ? (
        <LoadError title="Bağlantılar yüklenemedi" onRetry={onReload} />
      ) : open.length === 0 ? (
        <p className="text-secondary-foreground text-sm">Açık bağlantı yok.</p>
      ) : (
        <ul className="divide-border border-border divide-y rounded-lg border">
          {open.map((link) => (
            <li key={link.id} className="flex items-start justify-between gap-3 px-3 py-2">
              <div className="min-w-0 space-y-0.5">
                <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
                  <span className="min-w-0 wrap-anywhere">{link.label}</span>
                  <StatusChip {...DISPLAY_STATES[link.state]} />
                </p>
                <p className={`text-secondary-foreground wrap-anywhere ${TEXT_SECONDARY}`}>
                  {link.sessionId ? link.sessionTitle || 'Oturuma sabit' : 'Otomatik'}
                  {' · '}
                  {link.createdByName}, {formatWhen(link.createdAt)}
                </p>
                <p className={`text-secondary-foreground ${TEXT_SECONDARY}`}>
                  {link.lastSeenAt
                    ? `Son açık: ${formatWhen(link.lastSeenAt)}`
                    : 'Hiçbir ekranda açılmadı'}
                </p>
              </div>
              {canRevoke ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className={cn(BUTTON_TEXT, 'shrink-0')}
                  aria-label={`İptal et: ${link.label}`}
                  onClick={() => revoke(link)}
                >
                  İptal et
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {canRevoke ? (
        <p className={`text-secondary-foreground ${TEXT_SECONDARY}`}>
          Kapı görevlisini çıkarınca oluşturduğu bağlantılar kapanmaz; onları da iptal et.
        </p>
      ) : null}
      {dialog}
    </section>
  );
}
