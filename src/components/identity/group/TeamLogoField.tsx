'use client';

import { ImageIcon, Upload, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { ActionButton } from '@/components/chrome/ActionButton';
import { mediaApi, type Media } from '@/lib/api/media';
import { backgroundNaturalSize } from '@/lib/background-size';
import { publicMediaUrl } from '@/lib/event-media';
import { uploadMediaBatch } from '@/lib/media-upload-batch';
import { TEXT_SECONDARY } from '@/lib/ui/type-scale';

const ACCEPT = 'image/png,image/webp';

function addressOf(media: Media): string {
  return publicMediaUrl(media.sizes?.card?.url ?? media.url);
}

/** Whether the picked image is square; null when the browser cannot tell (core decides on the save). */
async function isSquare(file: File): Promise<boolean | null> {
  try {
    const { width, height } = await backgroundNaturalSize('', file.type, file);
    return width === height;
  } catch {
    return null;
  }
}

/**
 * The Team's logo: preview, upload and removal. A picked file is uploaded at once
 * and becomes the logo with the page's Kaydet.
 */
export function TeamLogoField({
  mediaId,
  onChange,
  uploading,
  onUploading,
  disabled = false,
}: {
  /** The logo's Media; '' without one. */
  mediaId: string;
  onChange: (mediaId: string) => void;
  /** Held by the page: its Kaydet waits for the upload. */
  uploading: boolean;
  onUploading: (uploading: boolean) => void;
  disabled?: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [addresses, setAddresses] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const known = !mediaId || mediaId in addresses;

  useEffect(() => {
    if (known) return;
    let live = true;
    const keep = (address: string) =>
      live && setAddresses((current) => ({ ...current, [mediaId]: address }));
    mediaApi.get(mediaId).then(
      (media) => keep(addressOf(media)),
      () => keep(''),
    );
    return () => {
      live = false;
    };
  }, [mediaId, known]);

  async function pick(file: File | undefined) {
    if (!file) return;
    setProblem(null);
    onUploading(true);
    try {
      if ((await isSquare(file)) === false) {
        setProblem('Logo kare olmalı.');
        return;
      }
      const { uploaded, refused, stopped } = await uploadMediaBatch([file], 'team_logo');
      const media = uploaded[0];
      if (media) {
        setAddresses((current) => ({ ...current, [media.id]: addressOf(media) }));
        onChange(media.id);
      }
      setProblem(refused[0]?.message ?? stopped?.message ?? null);
    } finally {
      onUploading(false);
    }
  }

  const address = addresses[mediaId];
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-4">
        <div className="border-border bg-accent flex size-20 shrink-0 items-center justify-center overflow-hidden rounded-lg border">
          {mediaId && address ? (
            <img src={address} alt="Ekip logosu" className="size-full object-contain" />
          ) : (
            <ImageIcon aria-hidden className="text-subtle-foreground size-6" />
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={input}
            type="file"
            accept={ACCEPT}
            aria-label="Logo seç"
            className="sr-only"
            tabIndex={-1}
            disabled={disabled || uploading}
            onChange={(event) => {
              void pick(event.target.files?.[0]);
              event.target.value = '';
            }}
          />
          <ActionButton
            icon={Upload}
            label={uploading ? 'Yükleniyor…' : mediaId ? 'Değiştir' : 'Yükle'}
            showLabel
            disabled={disabled || uploading}
            onClick={() => input.current?.click()}
          />
          {mediaId ? (
            <ActionButton
              icon={X}
              label="Kaldır"
              showLabel
              disabled={disabled || uploading}
              onClick={() => {
                setProblem(null);
                onChange('');
              }}
            />
          ) : null}
        </div>
      </div>
      <p className={`text-subtle-foreground ${TEXT_SECONDARY}`}>
        Kare PNG ya da WebP, en çok 1 MB.
      </p>
      {problem ? (
        <p role="alert" className={`text-destructive ${TEXT_SECONDARY}`}>
          {problem}
        </p>
      ) : null}
    </div>
  );
}
