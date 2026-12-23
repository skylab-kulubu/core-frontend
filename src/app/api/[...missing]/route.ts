import { bffProblem } from '@/lib/bff/forward';

/**
 * Any `/api/…` address the panel has no route for: a plain 404 problem, never the panel's not-found
 * page. Without it the page catch-all (`(authorized)/[module]`) answers such a call with HTML.
 * `/api/auth/token` is gone, because the page no longer holds a token (the panel's server puts it
 * on the calls); a page left open on an older script still asks for it, and gets a 404 it can read. The routes under `/api` match before this one.
 */
export const dynamic = 'force-dynamic';

function missing(): Response {
  return bffProblem(404);
}

export const GET = missing;
export const HEAD = missing;
export const POST = missing;
export const PUT = missing;
export const PATCH = missing;
export const DELETE = missing;
export const OPTIONS = missing;
