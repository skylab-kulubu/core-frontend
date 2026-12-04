import { coreFetch } from './core';
import type { MediaPurpose, MediaStatus } from '@/lib/media-purposes';

export type Media = {
  id: string;
  name: string;
  type: string;
  url: string;
  size: number;
  uploadedBy: string;
  kind: string;
  /** The Media purpose it was uploaded for (ADR-0052); `legacy` without one. */
  purpose?: MediaPurpose;
  /**
   * Whether a record uses it: `pending`, `attached` or `detached` (core media redesign ticket 02);
   * a scanned file is `scanning` until the malware scan ends, `rejected` when it refused it.
   */
  status?: MediaStatus;
  /** How the malware scan ended, on a rejected file: `infected`, `too_large_to_scan`, … */
  scanResult?: string;
  /** When a pending or detached Media is purged unless something links it. */
  expiresAt?: string;
  /** A raster image's sizes (`card` 400 px, `page` 1200 px), each with its address. */
  sizes?: Partial<Record<'card' | 'page', { url: string; width?: number; height?: number }>>;
  createdAt: string;
  updatedAt: string;
};

export const mediaApi = {
  /** Every current Media the caller may list (privileged people). */
  list: () => coreFetch<Media[]>('/v1/media'),
  /** `fresh`: past the read kept a moment for the page (a file whose scan is being waited on). */
  get: (id: string, fresh = false) =>
    coreFetch<Media>(`/v1/media/${encodeURIComponent(id)}`, fresh ? { cache: 'no-store' } : {}),
  upload: (file: File, purpose?: MediaPurpose) => {
    const body = new FormData();
    if (purpose) body.append('purpose', purpose);
    body.append('file', file);
    return coreFetch<Media>('/v1/media', { method: 'POST', body });
  },
};
