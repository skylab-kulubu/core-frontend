import type { NextRequest } from 'next/server';
import { CORE_API_URL } from '@/lib/api/core-url';
import { SHELL_TIMEOUT_MS } from '@/lib/api/shell';
import { isAdmin } from '@/lib/auth/groups';
import { panelOrigin } from '@/lib/auth/oauth2';
import { serverSession } from '@/lib/auth/server-access-token';
import { sessionUserFromAccessToken } from '@/lib/auth/session-user';
import { bffProblem } from '@/lib/bff/forward';
import { csrfRefusal } from '@/lib/bff/request-guard';
import { moduleHealth, noteModuleEvent, takeModuleEventSlot } from '@/lib/modules/health';
import { moduleEventFrom } from '@/lib/modules/telemetry';
import { boundedText } from '@/lib/security/bounded-text';
import { shellAnswerFrom, type ShellAnswer } from '@/lib/shell-apps';

/**
 * How the products' modules load in the panel. POST: the page reports one load or error of a
 * module (lib/modules/report.ts). GET: the last 24 hours, for ADMIN. Both only from the panel's own
 * page (request-guard.ts) and with a session.
 */
export const dynamic = 'force-dynamic';

const MAX_BODY = 1024;

const refusal = (request: NextRequest) =>
  csrfRefusal(request, panelOrigin() ?? request.nextUrl.origin) ? bffProblem(403) : null;

type Session = { token: string; id: string; groups: string[] };

async function sessionPerson(): Promise<Session | Response> {
  const session = await serverSession();
  if ('refused' in session) return bffProblem(session.refused);
  const person = sessionUserFromAccessToken(session.token);
  return person ? { token: session.token, id: person.id, groups: person.groups } : bffProblem(401);
}

/**
 * The person's apps from core, or the answer that refuses the call. The panel's server reads the
 * token without checking its signature; core checks it, so until core has answered nothing the
 * token says holds, and nothing is noted.
 */
async function appsFromCore(token: string): Promise<ShellAnswer | Response> {
  try {
    const answer = await fetch(`${CORE_API_URL}/v1/users/me/shell`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store',
      signal: AbortSignal.timeout(SHELL_TIMEOUT_MS),
    });
    if (answer.status === 401 || answer.status === 403) return bffProblem(answer.status);
    return (answer.ok && shellAnswerFrom(await answer.json())) || bffProblem(503);
  } catch {
    return bffProblem(503);
  }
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
  const person = await sessionPerson();
  if (person instanceof Response) return person;
  // Before core is asked, so that a flood does not reach it either
  if (!takeModuleEventSlot(person.id)) return bffProblem(429);
  const shell = await appsFromCore(person.token);
  if (shell instanceof Response) return shell;
  // Only a module core lists for the person: no made-up name reaches the log or the overview
  if (!shell.apps.some((app) => app.id === event.module && app.module)) return bffProblem(400);
  noteModuleEvent(event);
  return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });
}

export async function GET(request: NextRequest): Promise<Response> {
  const refused = refusal(request);
  if (refused) return refused;
  const person = await sessionPerson();
  if (person instanceof Response) return person;
  if (!isAdmin(person.groups)) return bffProblem(403);
  const shell = await appsFromCore(person.token);
  if (shell instanceof Response) return shell;
  return Response.json(moduleHealth(), { headers: { 'Cache-Control': 'no-store' } });
}
