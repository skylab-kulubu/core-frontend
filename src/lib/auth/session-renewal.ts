/**
 * Says when the session's access token was renewed, so what the page read
 * with the old one (the capabilities, the signed-in person's groups) is read
 * again. Roles and groups travel in the token: a membership changed in the
 * panel reaches the person with their next token, at most one token lifetime
 * (five minutes) later, without signing out and in (hub ticket ekip-yetkileri 05).
 *
 * The page never sees the token (ADR-0058): the panel's server puts it on
 * the calls it passes on and answers each one with the token's tag
 * (TOKEN_TAG_HEADER, a short hash of it), which changes when the token does.
 */

/** Dispatched on `window` when a request carries an access token the page has not seen before. */
export const SESSION_RENEWED_EVENT = 'skylab:session-renewed';

/** The BFF's answer header that names the access token it used, by a short hash (`/api/bff`). */
export const TOKEN_TAG_HEADER = 'X-Admin-Token-Tag';

/**
 * The tags seen lately, newest last. Answers arrive in any order: a slow one that left with the old
 * token may come after the first one with the new token, and must not say "renewed" again.
 */
const SEEN_TAGS = 8;
let seenTags: string[] = [];

/** Called with the tag of the token each call to core or Forms went out with (core.ts bffFetch). */
export function noteTokenTag(tag: string | null): void {
  if (!tag || typeof window === 'undefined' || seenTags.includes(tag)) return;
  const renewed = seenTags.length > 0;
  seenTags = [...seenTags, tag].slice(-SEEN_TAGS);
  if (renewed) window.dispatchEvent(new Event(SESSION_RENEWED_EVENT));
}

/** For tests: forget the tags seen. */
export function forgetNotedTokenTag(): void {
  seenTags = [];
}
