// src/lib/category-export.ts
//
// Browser-side façade over the shared category export serialisers. The actual
// formats (Netscape HTML + structured JSON document) live in
// `shared/categoryExport.ts` so the Cloudflare Functions export endpoint and
// the web client cannot drift apart. This module only adds the browser-only
// download helper.
//
// Format reference: <https://learn.microsoft.com/en-us/openspecs/ie_standards/ms-netscape/>

export * from '@shared/categoryExport';

/**
 * Browser download trigger. Creates a one-shot `Blob`, points a hidden
 * `<a>` at its object URL, clicks it, and cleans up. Safe under React 18
 * strict mode (no global state retained).
 */
export function downloadBlob(filename: string, content: string, mime: string): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const blob = new Blob([content], { type: mime + ';charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  // Some browsers require the anchor to be in the DOM to fire a click.
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  // Defer revoke so the download has a chance to start on all browsers.
  setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

/** Saves a fetched Blob under a filename (used with `api.downloadBlob`). */
export function saveBlobFile(blob: Blob, filename: string): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1_000);
}
