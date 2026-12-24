'use client';

import { Button, cn } from '@skylab-kulubu/skylcn-ui';
import { FileText, ImageIcon, ImagePlus, Paperclip, Upload, X } from 'lucide-react';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Field } from '@/components/chrome/Field';
import { FieldLabel } from '@/components/chrome/FieldLabel';
import { StatusChip } from '@/components/chrome/StatusChip';
import { useAuth } from '@/context/AuthContext';
import { mediaApi, type Media } from '@/lib/api/media';
import type { NewsAttachment, NewsCover, NewsGalleryImage } from '@/lib/api/news';
import { coreProblemMessage } from '@/lib/core-problems';
import { publicMediaUrl } from '@/lib/event-media';
import { NEWS_LIMITS, fileLabel, type NewsBodyImage } from '@/lib/news-form';
import { BUTTON_TEXT, TEXT_SECONDARY } from '@/lib/ui/type-scale';
import { directUpload, sessionUploadStore } from '@/lib/uploads/direct-upload';
import { formatBytes, scanResultMessage } from '@/lib/uploads/messages';

/** How often a file still being scanned is read again, and for how long at most. */
export const SCAN_POLL_MS = 5000;
const SCAN_POLL_LIMIT = 60;

const IMAGE_TYPES = 'image/jpeg,image/png,image/webp,image/gif';

/** The News's Media by id: the uploads of this visit and those its version names, read once. */
export type MediaInfo = ReadonlyMap<string, Media>;

/**
 * Reads the Media the version names (core answers them by id alone) and keeps this visit's
 * uploads beside them, for the thumbnails, the file names and the body images' addresses.
 */
export function useMediaInfo(ids: readonly string[]): {
  info: MediaInfo;
  add: (media: Media) => void;
} {
  const [info, setInfo] = useState<Map<string, Media>>(() => new Map());
  const asked = useRef(new Set<string>());
  const key = [...new Set(ids)].sort().join(',');

  useEffect(() => {
    const missing = key.split(',').filter((id) => id && !asked.current.has(id));
    if (!missing.length) return;
    let cancelled = false;
    for (const id of missing) asked.current.add(id);
    void Promise.all(missing.map((id) => mediaApi.get(id).catch(() => null))).then((rows) => {
      if (cancelled) return;
      setInfo((current) => {
        const next = new Map(current);
        for (const row of rows) if (row && !next.has(row.id)) next.set(row.id, row);
        return next;
      });
    });
    return () => {
      cancelled = true;
      // Read again on the next draw; a request left behind only fills the cache
      for (const id of missing) asked.current.delete(id);
    };
  }, [key]);

  const add = useCallback((media: Media) => {
    asked.current.add(media.id);
    setInfo((current) => new Map(current).set(media.id, media));
  }, []);

  return { info, add };
}

/** A picture's address in one of its sizes, the original when the size is not there yet. */
export function imageUrl(media: Media | undefined, size: 'card' | 'page' = 'card'): string {
  if (!media) return '';
  return publicMediaUrl(media.sizes?.[size]?.url || media.url);
}

/** Uploads a body picture as a News image: its id and the `page` address the body names. */
export async function uploadBodyImage(
  file: File,
  add: (media: Media) => void,
): Promise<NewsBodyImage> {
  const media = await mediaApi.upload(file, 'news_image');
  add(media);
  return { id: media.id, url: media.sizes?.page?.url || media.url };
}

/** The picture whole on a quiet ground; a placeholder while it has none. */
export function Thumb({ src, className }: { src: string; className?: string }) {
  return (
    <span
      className={cn(
        'bg-muted border-border-subtle grid shrink-0 place-items-center overflow-hidden rounded-md border',
        className,
      )}
    >
      {src ? (
        <img src={src} alt="" className="size-full object-contain" />
      ) : (
        <ImageIcon className="text-subtle-foreground size-5" aria-hidden />
      )}
    </span>
  );
}

function ErrorLine({ text, id }: { text: string | null; id?: string }) {
  return text ? (
    <p id={id} role="alert" className={`text-destructive ${TEXT_SECONDARY}`}>
      {text}
    </p>
  ) : null;
}

/** A hidden file input opened by a button; each chosen file goes to `onFiles`. */
function FilePicker({
  accept,
  multiple,
  label,
  icon: Icon,
  busy,
  disabled,
  inputLabel,
  onFiles,
}: {
  accept: string;
  multiple?: boolean;
  label: string;
  icon: typeof Upload;
  busy?: string | null;
  disabled?: boolean;
  inputLabel: string;
  onFiles: (files: File[]) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <input
        ref={input}
        type="file"
        accept={accept}
        multiple={multiple}
        aria-label={inputLabel}
        className="sr-only"
        tabIndex={-1}
        onChange={(event) => {
          onFiles(Array.from(event.target.files ?? []));
          event.target.value = '';
        }}
      />
      <Button
        type="button"
        size="sm"
        variant="outline"
        className={BUTTON_TEXT}
        disabled={Boolean(busy) || disabled}
        onClick={() => input.current?.click()}
      >
        <Icon aria-hidden />
        {busy || label}
      </Button>
    </>
  );
}

/**
 * The cover: the picture, its alternative text (required before the News is sent), a new
 * upload or none.
 */
export function NewsCoverField({
  value,
  onChange,
  info,
  onUploaded,
}: {
  value: NewsCover | null;
  onChange: (cover: NewsCover | null) => void;
  info: MediaInfo;
  onUploaded: (media: Media) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const altId = useId();
  const missingAlt = Boolean(value && !value.alt.trim());

  async function upload(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const media = await mediaApi.upload(file, 'news_image');
      onUploaded(media);
      onChange({ mediaId: media.id, alt: value?.alt ?? '' });
    } catch (err) {
      setError(coreProblemMessage(err, 'Görsel yüklenemedi'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-2">
      <Thumb
        src={value ? imageUrl(info.get(value.mediaId), 'page') : ''}
        className="aspect-[16/9] w-full"
      />
      <div className="flex flex-wrap gap-1.5">
        <FilePicker
          accept={IMAGE_TYPES}
          label={value ? 'Değiştir' : 'Yükle'}
          icon={Upload}
          busy={busy ? 'Yükleniyor…' : null}
          inputLabel="Kapak görseli dosyası"
          onFiles={(files) => void upload(files[0])}
        />
        {value ? (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className={BUTTON_TEXT}
            onClick={() => onChange(null)}
          >
            <X aria-hidden />
            Kaldır
          </Button>
        ) : null}
      </div>
      {value ? (
        <label htmlFor={altId} className="block space-y-1">
          <FieldLabel>Kapağın açıklaması (alt metin)</FieldLabel>
          <Field
            id={altId}
            value={value.alt}
            maxLength={NEWS_LIMITS.alt}
            aria-invalid={missingAlt}
            onChange={(event) => onChange({ ...value, alt: event.target.value })}
          />
        </label>
      ) : null}
      <ErrorLine text={error} />
    </div>
  );
}

/** The gallery: up to 40 photos, each with its alternative text and caption. */
export function NewsGalleryField({
  value,
  onChange,
  info,
  onUploaded,
}: {
  value: NewsGalleryImage[];
  onChange: (gallery: NewsGalleryImage[]) => void;
  info: MediaInfo;
  onUploaded: (media: Media) => void;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // The list as it stands after each upload, so photos added one by one keep each other
  const latest = useRef(value);
  latest.current = value;
  const room = NEWS_LIMITS.gallery - value.length;

  async function upload(files: File[]) {
    const chosen = files.slice(0, room);
    if (!chosen.length) return;
    setError(null);
    for (const [index, file] of chosen.entries()) {
      setBusy(`Yükleniyor ${index + 1}/${chosen.length}`);
      try {
        const media = await mediaApi.upload(file, 'news_image');
        onUploaded(media);
        latest.current = [...latest.current, { mediaId: media.id, alt: '', caption: '' }];
        onChange(latest.current);
      } catch (err) {
        setError(`${file.name}: ${coreProblemMessage(err, 'Görsel yüklenemedi')}`);
      }
    }
    setBusy(null);
  }

  function edit(index: number, change: Partial<NewsGalleryImage>) {
    onChange(value.map((row, at) => (at === index ? { ...row, ...change } : row)));
  }

  return (
    <div className="space-y-2">
      {value.length ? (
        <ul className="space-y-2">
          {value.map((row, index) => (
            <li
              key={`${row.mediaId}-${index}`}
              className="border-border-subtle flex items-start gap-2 rounded-md border p-2"
            >
              <Thumb src={imageUrl(info.get(row.mediaId))} className="aspect-[4/3] w-20 sm:w-24" />
              <div className="grid min-w-0 flex-1 gap-1.5">
                <Field
                  aria-label={`${index + 1}. fotoğrafın açıklaması (alt metin)`}
                  placeholder="Açıklama (alt metin)"
                  value={row.alt ?? ''}
                  maxLength={NEWS_LIMITS.alt}
                  onChange={(event) => edit(index, { alt: event.target.value })}
                />
                <Field
                  aria-label={`${index + 1}. fotoğrafın alt yazısı`}
                  placeholder="Alt yazı"
                  value={row.caption ?? ''}
                  maxLength={NEWS_LIMITS.caption}
                  onChange={(event) => edit(index, { caption: event.target.value })}
                />
              </div>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className={BUTTON_TEXT}
                aria-label={`${index + 1}. fotoğrafı kaldır`}
                onClick={() => onChange(value.filter((_, at) => at !== index))}
              >
                <X aria-hidden />
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <FilePicker
          accept={IMAGE_TYPES}
          multiple
          label="Fotoğraf ekle"
          icon={ImagePlus}
          busy={busy}
          disabled={room <= 0}
          inputLabel="Galeri fotoğrafları"
          onFiles={(files) => void upload(files)}
        />
        <span className={`text-subtle-foreground ${TEXT_SECONDARY}`}>
          {value.length}/{NEWS_LIMITS.gallery}
        </span>
      </div>
      <ErrorLine text={error} />
    </div>
  );
}

/** The attachments: up to 10 PDFs, each sent straight to storage and scanned before it opens. */
export function NewsAttachmentsField({
  value,
  onChange,
  info,
  onUploaded,
}: {
  value: NewsAttachment[];
  onChange: (attachments: NewsAttachment[]) => void;
  info: MediaInfo;
  onUploaded: (media: Media) => void;
}) {
  const { user } = useAuth();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef(value);
  latest.current = value;
  const room = NEWS_LIMITS.attachments - value.length;
  // A file opens only once the malware scan finds it clean: read it again until it ends
  const scanning = value
    .map((row) => row.mediaId)
    .filter((id) => info.get(id)?.status === 'scanning')
    .join(',');
  useEffect(() => {
    if (!scanning) return undefined;
    // Each set of files waited on has its own reads: a new upload starts them again
    let polls = 0;
    const timer = window.setInterval(() => {
      polls += 1;
      if (polls > SCAN_POLL_LIMIT) {
        window.clearInterval(timer);
        return;
      }
      for (const id of scanning.split(',')) {
        mediaApi
          .get(id, true)
          .then(onUploaded)
          .catch(() => undefined);
      }
    }, SCAN_POLL_MS);
    return () => window.clearInterval(timer);
  }, [scanning, onUploaded]);

  async function upload(files: File[]) {
    const chosen = files.slice(0, room);
    if (!chosen.length) return;
    setError(null);
    for (const file of chosen) {
      setBusy('Yükleniyor…');
      try {
        const media = await directUpload(file, 'news_file', {
          store: sessionUploadStore(user?.id),
          onProgress: ({ sent, total }) =>
            setBusy(total ? `Yükleniyor %${Math.floor((sent / total) * 100)}` : 'Yükleniyor…'),
        });
        onUploaded(media);
        latest.current = [...latest.current, { mediaId: media.id, label: fileLabel(file.name) }];
        onChange(latest.current);
      } catch (err) {
        setError(
          `${file.name}: ${err instanceof Error && err.message ? err.message : coreProblemMessage(err, 'Dosya yüklenemedi')}`,
        );
      }
    }
    setBusy(null);
  }

  return (
    <div className="space-y-2">
      {value.length ? (
        <ul className="space-y-2">
          {value.map((row, index) => {
            const media = info.get(row.mediaId);
            const status = media?.status;
            return (
              <li
                key={`${row.mediaId}-${index}`}
                className="border-border-subtle flex items-center gap-2 rounded-md border p-2"
              >
                <FileText className="text-subtle-foreground size-5 shrink-0" aria-hidden />
                <div className="grid min-w-0 flex-1 gap-1">
                  <Field
                    aria-label={`${index + 1}. dosyanın adı`}
                    value={row.label}
                    maxLength={NEWS_LIMITS.label}
                    aria-invalid={!row.label.trim()}
                    onChange={(event) =>
                      onChange(
                        value.map((item, at) =>
                          at === index ? { ...item, label: event.target.value } : item,
                        ),
                      )
                    }
                  />
                  {media ? (
                    <span className={`text-subtle-foreground truncate ${TEXT_SECONDARY}`}>
                      {[media.name, media.size ? formatBytes(media.size) : '']
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  ) : null}
                  {status === 'rejected' ? (
                    <span role="alert" className={`text-destructive ${TEXT_SECONDARY}`}>
                      {scanResultMessage(media?.scanResult)}
                    </span>
                  ) : null}
                </div>
                {status === 'scanning' ? <StatusChip kind="pending" label="Taranıyor" /> : null}
                {status === 'rejected' ? <StatusChip kind="cancelled" label="Reddedildi" /> : null}
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className={BUTTON_TEXT}
                  aria-label={`${index + 1}. dosyayı kaldır`}
                  onClick={() => onChange(value.filter((_, at) => at !== index))}
                >
                  <X aria-hidden />
                </Button>
              </li>
            );
          })}
        </ul>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <FilePicker
          accept="application/pdf"
          multiple
          label="PDF ekle"
          icon={Paperclip}
          busy={busy}
          disabled={room <= 0}
          inputLabel="Eklenecek PDF dosyaları"
          onFiles={(files) => void upload(files)}
        />
        <span className={`text-subtle-foreground ${TEXT_SECONDARY}`}>
          {value.length}/{NEWS_LIMITS.attachments}
        </span>
      </div>
      <ErrorLine text={error} />
    </div>
  );
}
