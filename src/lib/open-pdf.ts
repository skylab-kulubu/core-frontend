import { exportSlug, saveBlob } from '@/lib/api/exports';

/** A sample's file name: `ornek-sertifika-<what it was drawn for>.pdf`, as core names its own. */
export function samplePdfName(kind: 'bilet' | 'sertifika', name: string): string {
  return `ornek-${kind}-${exportSlug(name)}.pdf`;
}

/**
 * Shows a PDF that core drew: in a new tab, or as a download named `fileName` where the browser
 * blocks the tab. It does so once the drawing outlasts the click that asked for it.
 */
export function openPdf(pdf: Blob, fileName: string): void {
  const url = URL.createObjectURL(pdf);
  // Not `noopener`: with it the answer is null for an open tab too
  const tab = window.open(url, '_blank');
  if (!tab) {
    URL.revokeObjectURL(url);
    saveBlob(pdf, fileName);
    return;
  }
  tab.opener = null;
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
