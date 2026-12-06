'use client';

import { buttonVariants, cn } from '@skylab-kulubu/skylcn-ui';
import { ExternalLink, FileText } from 'lucide-react';
import { imageUrl, type MediaInfo } from '@/components/news/NewsMediaFields';
import { RichTextView } from '@/components/news/RichTextEditor';
import type { NewsKind, NewsPreview as NewsProjection } from '@/lib/api/news';
import { KIND_UNTITLED } from '@/lib/news-ui';
import { BUTTON_TEXT, TEXT_SECONDARY } from '@/lib/ui/type-scale';

const DAY = new Intl.DateTimeFormat('tr-TR', {
  dateStyle: 'long',
  timeStyle: 'short',
  timeZone: 'Europe/Istanbul',
});

function when(raw: string | null | undefined): string {
  if (!raw) return '';
  const at = new Date(raw);
  return Number.isNaN(at.getTime()) ? '' : DAY.format(at);
}

/** What the preview draws: core's projection, or the form as it stands before the first save. */
export type NewsPreviewData = Pick<
  NewsProjection,
  'title' | 'summary' | 'body' | 'cover' | 'gallery' | 'attachments' | 'links' | 'cta' | 'author'
> &
  Partial<Pick<NewsProjection, 'surfaces' | 'canonicalUrl' | 'publishAt' | 'expiresAt' | 'tags'>>;

/**
 * The record about as a site shows it: the cover whole, the title, the byline (the Team, never
 * a person), the summary, the body, the gallery, the files and the links; under it where it
 * goes out and its address.
 */
export function NewsPreview({
  kind,
  data,
  info,
}: {
  kind: NewsKind;
  data: NewsPreviewData;
  info: MediaInfo;
}) {
  const cover = data.cover ? imageUrl(info.get(data.cover.mediaId), 'page') : '';
  const dates = [when(data.publishAt), data.expiresAt ? `bitiş ${when(data.expiresAt)}` : '']
    .filter(Boolean)
    .join(' · ');
  return (
    <article
      aria-label="Önizleme"
      className="bg-card border-border-subtle space-y-4 rounded-lg border p-4 sm:p-6"
    >
      {cover ? (
        <div className="bg-muted border-border-subtle grid aspect-[16/9] w-full place-items-center overflow-hidden rounded-md border">
          <img src={cover} alt={data.cover?.alt ?? ''} className="size-full object-contain" />
        </div>
      ) : null}
      <div className="space-y-1">
        <h2 className="text-foreground-strong text-2xl leading-tight font-semibold">
          {data.title.trim() || KIND_UNTITLED[kind]}
        </h2>
        <p className={`text-subtle-foreground ${TEXT_SECONDARY}`}>
          {[data.author, dates].filter(Boolean).join(' · ')}
        </p>
      </div>
      {data.summary.trim() ? (
        <p className="text-secondary-foreground text-[15px]/6">{data.summary}</p>
      ) : null}
      <RichTextView html={data.body} />
      {data.gallery?.length ? (
        <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3" aria-label="Galeri">
          {data.gallery.map((photo, index) => (
            <li key={`${photo.mediaId}-${index}`} className="space-y-1">
              <div className="bg-muted border-border-subtle grid aspect-[4/3] place-items-center overflow-hidden rounded-md border">
                <img
                  src={imageUrl(info.get(photo.mediaId))}
                  alt={photo.alt ?? ''}
                  className="size-full object-contain"
                />
              </div>
              {photo.caption ? (
                <p className={`text-subtle-foreground ${TEXT_SECONDARY}`}>{photo.caption}</p>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      {data.attachments?.length || data.links?.length || data.cta ? (
        <ul className="space-y-1.5">
          {data.attachments?.map((file, index) => (
            <li key={`f-${file.mediaId}-${index}`} className="flex items-center gap-2 text-sm">
              <FileText className="text-subtle-foreground size-4" aria-hidden />
              {file.label}
            </li>
          ))}
          {data.links?.map((link, index) => (
            <li key={`l-${index}`} className="flex items-center gap-2 text-sm">
              <ExternalLink className="text-subtle-foreground size-4" aria-hidden />
              <span>{link.label}</span>
              <span className={`text-subtle-foreground truncate ${TEXT_SECONDARY}`}>
                {link.url}
              </span>
            </li>
          ))}
          {data.cta ? (
            <li>
              <span className={cn(buttonVariants({ variant: 'primary', size: 'sm' }), BUTTON_TEXT)}>
                {data.cta.label}
              </span>
            </li>
          ) : null}
        </ul>
      ) : null}
      {data.surfaces?.length || data.canonicalUrl ? (
        <p
          className={`text-subtle-foreground border-border-subtle border-t pt-3 ${TEXT_SECONDARY}`}
        >
          {[
            data.surfaces?.length
              ? `Yayın yeri: ${data.surfaces.map((surface) => surface.name).join(', ')}`
              : '',
            data.canonicalUrl ?? '',
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>
      ) : null}
    </article>
  );
}
