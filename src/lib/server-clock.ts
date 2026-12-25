let offset = 0;

/** Learns the server's clock from an answer's `Date` header; one without it changes nothing. */
export function noteServerTime(date: string | null | undefined): void {
  const at = Date.parse(date ?? '');
  if (!Number.isNaN(at)) offset = at - Date.now();
}

/** Now by the server's clock, to the second; this device's until an answer named the time. */
export const serverNow = () => Date.now() + offset;
