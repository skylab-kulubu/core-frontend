/**
 * The address of a call the page made to core, as core receives it. The page calls core through the
 * panel's server (`/api/bff/core/v1/…`, ADR-0058), which passes the path and query on unchanged;
 * this reads such a call on a stand-in origin, so a test checks core's path and query as before.
 * Any other address is read as it is.
 */
export function coreCallUrl(input: RequestInfo | URL): URL {
  const url = String(input);
  const bff = /^\/api\/bff\/core(?=\/)/;
  if (!bff.test(url)) return new URL(url);
  return new URL(url.replace(bff, 'https://core.test'));
}
