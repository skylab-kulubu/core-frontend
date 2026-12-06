'use client';

import { useEffect, useRef, useState } from 'react';
import { certificatesApi, type CertificateLayout } from '@/lib/api/certificates';
import { mediaApi } from '@/lib/api/media';
import { publicMediaUrl } from '@/lib/event-media';

export type TemplateBackground = { url: string; type?: string } | null;

/** The long side a private background is drawn at for a card (a PDF's page as a PNG). */
const THUMB_PX = 600;

/**
 * The background picture of each layout, by its Media id, read once per id: a template's
 * card and a default's row draw it small. A private Media (a certificate_asset) has no
 * address: core's asset route draws it for who may edit the template. An unreadable Media
 * is null (the page colour shows).
 */
export function useTemplateBackgrounds(
  layouts: ReadonlyArray<CertificateLayout | undefined>,
): Record<string, TemplateBackground> {
  const ids = [
    ...new Set(layouts.map((layout) => layout?.backgroundMediaId).filter(Boolean) as string[]),
  ];
  const key = ids.sort().join(',');
  const [found, setFound] = useState<Record<string, TemplateBackground>>({});
  const objectUrls = useRef<string[]>([]);
  useEffect(() => {
    const urls = objectUrls.current;
    return () => urls.forEach((url) => URL.revokeObjectURL(url));
  }, []);

  useEffect(() => {
    if (!key) return;
    let cancelled = false;
    const wanted = key.split(',');
    const drawn = async (id: string): Promise<TemplateBackground> => {
      const blob = await certificatesApi.assetPreview(id, THUMB_PX).catch(() => null);
      // Drawn after the page closed (or the list changed): no address to free later
      if (!blob || cancelled) return null;
      const url = URL.createObjectURL(blob);
      objectUrls.current.push(url);
      return { url, type: blob.type };
    };
    void Promise.all(
      wanted.map(async (id): Promise<[string, TemplateBackground]> => {
        const media = await mediaApi.get(id).catch(() => null);
        if (media?.url) return [id, { url: publicMediaUrl(media.url), type: media.type }];
        return [id, await drawn(id)];
      }),
    ).then((rows) => {
      if (!cancelled) setFound((current) => ({ ...current, ...Object.fromEntries(rows) }));
    });
    return () => {
      cancelled = true;
    };
  }, [key]);

  return found;
}

/** The layout a template shows: its published version's, or its draft's before one. */
export function shownLayout(template: {
  publishedVersion?: { layout?: CertificateLayout };
  draftLayout?: CertificateLayout;
}): CertificateLayout {
  return template.publishedVersion?.layout ?? template.draftLayout ?? BLANK_LAYOUT;
}

/** A blank A4 page, for a template whose layout did not come with it. */
const BLANK_LAYOUT: CertificateLayout = {
  width: 1123,
  height: 794,
  orientation: 'landscape',
  backgroundColor: '#ffffff',
  elements: [],
};
