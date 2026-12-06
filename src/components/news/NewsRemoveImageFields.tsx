'use client';

import { useId, useState } from 'react';
import { imageUrl, Thumb, type MediaInfo } from '@/components/news/NewsMediaFields';
import type { RemovableImage } from '@/lib/news-ui';
import { TEXT_SECONDARY } from '@/lib/ui/type-scale';

/**
 * "Görseli kaldır": which of the record's images goes, each with where it shows (Kapak, Galeri,
 * İçerik, Paylaşım görseli). The choice is kept by the question that shows it.
 */
export function NewsRemoveImageFields({
  images,
  info,
  onChange,
}: {
  images: readonly RemovableImage[];
  info: MediaInfo;
  onChange: (mediaId: string) => void;
}) {
  const name = useId();
  const [chosen, setChosen] = useState('');
  return (
    <fieldset className="space-y-2">
      <legend className="text-muted-foreground mb-1 text-[13px]/5 font-medium">Görsel</legend>
      {images.map((image) => {
        const media = info.get(image.id);
        return (
          <label
            key={image.id}
            className="border-border-subtle has-[:checked]:border-primary flex items-center gap-3 rounded-md border p-2"
          >
            <input
              type="radio"
              name={name}
              value={image.id}
              checked={chosen === image.id}
              onChange={() => {
                setChosen(image.id);
                onChange(image.id);
              }}
            />
            <Thumb src={imageUrl(media)} className="size-14" />
            <span className="min-w-0">
              <span className="text-secondary-foreground block truncate text-sm">
                {image.places.join(', ')}
              </span>
              {media?.name ? (
                <span className={`text-subtle-foreground block truncate ${TEXT_SECONDARY}`}>
                  {media.name}
                </span>
              ) : null}
            </span>
          </label>
        );
      })}
    </fieldset>
  );
}
