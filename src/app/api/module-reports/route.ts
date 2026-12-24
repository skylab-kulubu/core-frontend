import type { NextRequest } from 'next/server';
import { CORE_API_URL } from '@/lib/api/core-url';
import { isAdmin } from '@/lib/auth/groups';
import { panelOrigin } from '@/lib/auth/oauth2';
import { serverSession } from '@/lib/auth/server-access-token';
import { sessionUserFromAccessToken } from '@/lib/auth/session-user';
import { bffProblem } from '@/lib/bff/forward';
import { csrfRefusal } from '@/lib/bff/request-guard';
import { moduleHealth, noteModuleEvent, takeModuleEventSlot } from '@/lib/modules/health';
import { moduleEventFrom } from '@/lib/modules/telemetry';
import { boundedText } from '@/lib/security/bounded-text';

/**
 * How the products' modules load in the panel. POST: the page reports one load or error of a
 * module (lib/modules/report.ts). GET: the last 24 hours, for ADMIN. Both only from the panel's own
 * page (request-guard.ts) and with a session.
 */
export const dynamic = 'force-dynamic';

const MAX_BODY = 1024;
const CORE_TIMEOUT_MS = 5_000;

const refusal = (request: NextRequest) =>
  csrfRefusal(request, panelOrigin() ?? request.nextUrl.origin) ? bffProblem(403) : null;

/**
 * The signed-in person's groups, or the answer that refuses them. The panel's server only reads the
 * token; core, which checks its signature, is asked whether it holds.
 */
async function groupsOfSession(): Promise<string[] | Response> {
  const session = await serverSession();
  if ('refused' in session) return bffProblem(session.refused);
  try {
    const answer = await fetch(`${CORE_API_URL}/v1/users/me`, {
      headers: { Authorization: `Bearer ${session.token}` },
      cache: 'no-store',
      signal: AbortSignal.timeout(CORE_TIMEOUT_MS),
    });
    await answer.body?.cancel();
    if (answer.status === 401 || answer.status === 403) return bffProblem(answer.status);
    if (!answer.ok) return bffProblem(503);
  } catch {
    return bffProblem(503);
  }
  return sessionUserFromAccessToken(session.token)?.groups ?? [];
}

export async function POST(request: NextRequest): Promise<Response> {
  const refused = refusal(request);
  if (refused) return refused;
  const text = await boundedText(request, MAX_BODY).catch(() => null);
  if (text === null) return bffProblem(413);
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return bffProblem(400);
  }
  const event = moduleEventFrom(body);
  if (!event) return bffProblem(400);
  // Before core is asked, so that a flood does not reach it either
  if (!takeModuleEventSlot()) return bffProblem(429);
  const groups = await groupsOfSession();
  if (groups instanceof Response) return groups;
  noteModuleEvent(event);
  return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });
}

export async function GET(request: NextRequest): Promise<Response> {
  const refused = refusal(request);
  if (refused) return refused;
  const groups = await groupsOfSession();
  if (groups instanceof Response) return groups;
  if (!isAdmin(groups)) return bffProblem(403);
  return Response.json(moduleHealth(), { headers: { 'Cache-Control': 'no-store' } });
}
