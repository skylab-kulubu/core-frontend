import { centreCrop, withoutExif, type InstagramShape } from '@/lib/instagram';

/** The picture read with the CDN's leave (CORS), so the canvas it is drawn on can be saved. */
async function load(src: string): Promise<HTMLImageElement> {
  const image = new Image();
  image.crossOrigin = 'anonymous';
  image.src = src;
  await image.decode();
  return image;
}

/**
 * A picture cut from its middle to the shape, as a JPEG without EXIF; what was transparent is
 * white. `sources` are tried in turn: the original, then a smaller size for a device that cannot
 * open a large one. Browser only.
 */
export async function instagramJpeg(
  sources: readonly string[],
  shape: InstagramShape,
): Promise<Blob> {
  let image: HTMLImageElement | null = null;
  for (const src of sources) {
    image = await load(src).catch(() => null);
    if (image) break;
  }
  if (!image) throw new Error('image unavailable');
  const canvas = document.createElement('canvas');
  try {
    canvas.width = shape.width;
    canvas.height = shape.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('canvas unavailable');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, shape.width, shape.height);
    ctx.imageSmoothingQuality = 'high';
    const crop = centreCrop(image.naturalWidth, image.naturalHeight, shape);
    ctx.drawImage(image, crop.x, crop.y, crop.w, crop.h, 0, 0, shape.width, shape.height);
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('jpeg failed'))), 'image/jpeg', 0.92);
    });
    const bytes = new Uint8Array(await blob.arrayBuffer());
    return new Blob([withoutExif(bytes)], { type: 'image/jpeg' });
  } finally {
    // Safari keeps a canvas's memory until its size is let go
    canvas.width = 0;
    canvas.height = 0;
    image.removeAttribute('src');
  }
}
