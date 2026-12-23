import type { ShortUrl } from '@/lib/api/urls';
import { isManaged } from '@/lib/short-links';

/** The two shapes a News's pictures are cut to for Instagram's feed. */
export const INSTAGRAM_SHAPES = {
  portrait: { label: 'Dikey 4:5 (1080×1350)', width: 1080, height: 1350 },
  square: { label: 'Kare 1:1 (1080×1080)', width: 1080, height: 1080 },
} as const;

export type InstagramShapeKey = keyof typeof INSTAGRAM_SHAPES;
export type InstagramShape = (typeof INSTAGRAM_SHAPES)[InstagramShapeKey];

export const CAPTION_LIMIT = 2200;
export const HASHTAG_LIMIT = 30;

/** The largest part of a w × h picture with the shape's sides, from its middle. */
export function centreCrop(
  w: number,
  h: number,
  shape: Pick<InstagramShape, 'width' | 'height'>,
): { x: number; y: number; w: number; h: number } {
  const scale = Math.min(w / shape.width, h / shape.height);
  const cw = shape.width * scale;
  const ch = shape.height * scale;
  return { x: (w - cw) / 2, y: (h - ch) / 2, w: cw, h: ch };
}

/**
 * A JPEG without its EXIF and XMP (APP1) segments: a canvas carries nothing of the source's, but
 * some browsers write an EXIF block of their own. The colour profile (APP2) stays. Bytes that do
 * not read as a JPEG come back as they are.
 */
export function withoutExif(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  const kept: Uint8Array[] = [bytes.subarray(0, 2)];
  let at = 2;
  // Segments up to the start of the scan (FFDA): FF, a marker, a two-byte length and its data
  while (at + 4 <= bytes.length && bytes[at] === 0xff && bytes[at + 1] !== 0xda) {
    const end = at + 2 + ((bytes[at + 2] << 8) | bytes[at + 3]);
    if (bytes[at + 1] !== 0xe1) kept.push(bytes.subarray(at, end));
    at = end;
  }
  kept.push(bytes.subarray(at));
  const out = new Uint8Array(kept.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of kept) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

/** A News's tags as hashtags: letters, digits and _ alone, each once. */
export function hashtagsOf(tags: readonly string[] | null | undefined): string[] {
  const seen = new Map<string, string>();
  for (const tag of tags ?? []) {
    const word = tag.normalize('NFC').replace(/[^\p{L}\p{N}_]/gu, '');
    const key = word.toLocaleLowerCase('tr');
    if (word && !seen.has(key)) seen.set(key, `#${word}`);
  }
  return [...seen.values()];
}

/** The post's text to start from: the title, the summary and the tags, a blank line between. */
export function captionOf(news: { title: string; summary: string; tags: string[] | null }): string {
  return [news.title.trim(), news.summary.trim(), hashtagsOf(news.tags).join(' ')]
    .filter(Boolean)
    .join('\n\n');
}

/**
 * How much of Instagram's room a text takes. Its limit is not on what a reader sees as one
 * character: an emoji is two or more. UTF-16 units are the largest of the counts in use, so a
 * text within the limit here is within it there.
 */
export function captionCount(text: string): { length: number; hashtags: number } {
  return { length: text.length, hashtags: text.match(/#[\p{L}\p{N}_]/gu)?.length ?? 0 };
}

/** What keeps Instagram from taking the text, or null. */
export function captionProblem(text: string): string | null {
  const { length, hashtags } = captionCount(text);
  if (length > CAPTION_LIMIT) return `Metin ${length - CAPTION_LIMIT} karakter uzun.`;
  if (hashtags > HASHTAG_LIMIT) return `En çok ${HASHTAG_LIMIT} etiket olabilir.`;
  return null;
}

/** The News page's address with the tags its Instagram visits are counted by. */
export function instagramTarget(canonicalUrl: string, slug: string): string {
  const url = new URL(canonicalUrl);
  url.searchParams.set('utm_source', 'instagram');
  url.searchParams.set('utm_medium', 'social');
  url.searchParams.set('utm_campaign', slug);
  return url.toString();
}

/** The Short link's name from the News's slug (at most 80): core takes 64 characters. */
export function aliasOfSlug(slug: string): string {
  return slug.slice(0, 64).replace(/-+$/, '');
}

/** The Short link already made to this address, if the list holds one. */
export function linkTo(rows: readonly ShortUrl[], target: string): ShortUrl | null {
  return rows.find((row) => row.url === target && !isManaged(row)) ?? null;
}
