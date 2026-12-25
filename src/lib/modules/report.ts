import { ADMIN_REQUEST_HEADER, ADMIN_REQUEST_VALUE } from '@/lib/bff/request-guard';
import type { PanelModule } from './registry';
import {
  MODULE_REPORTS_PATH,
  type ModuleErrorKind,
  type ModuleEvent,
  type ModuleStage,
} from './telemetry';

type Build = Pick<PanelModule, 'id' | 'version'>;

/** What one page may send: a module that breaks over and over says nothing new. */
const MAX_REPORTS_PER_PAGE = 30;
let sent = 0;

/** To the panel's server (app/api/module-reports). Never holds up or breaks the page. */
async function send(event: ModuleEvent): Promise<void> {
  if (sent >= MAX_REPORTS_PER_PAGE) return;
  sent += 1;
  try {
    const answer = await fetch(MODULE_REPORTS_PATH, {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        [ADMIN_REQUEST_HEADER]: ADMIN_REQUEST_VALUE,
      },
      body: JSON.stringify(event),
      // Goes out even when the person leaves the page; a redirect to the login is not followed
      keepalive: true,
      redirect: 'manual',
    });
    // An unread body keeps the request open
    await answer.text();
  } catch {
    // The console has the error itself
  }
}

/** The kind alone: an error's words may carry an address or a person's data. */
function kindOf(error: unknown): ModuleErrorKind {
  if (!(error instanceof Error)) return 'other';
  const { name, message } = error;
  if (/^(refused: |panel module script refused)/.test(message)) return 'refused';
  if (name === 'TimeoutError' || / no answer in \d+ ms$/.test(message)) return 'timeout';
  // Module Federation's words for the entry, and the bundler's for a file after it
  if (/ScriptNetworkError.*timed out/.test(message)) return 'timeout';
  if (message.includes('ScriptExecutionError')) return 'code';
  if (name === 'ChunkLoadError' || /RUNTIME-00[18]/.test(message)) return 'script';
  return /^(Type|Reference|Range|Syntax)Error$/.test(name) ? 'code' : 'other';
}

function stageOf(info: Readonly<Record<string, string>>): ModuleStage {
  if (info.stage === './menu') return 'menu';
  if (info.stage === './app') return 'app';
  if (info.stage === 'draw') return 'draw';
  // The contract package names the section whose links did not come
  return 'menu' in info ? 'links' : 'module';
}

/**
 * A module's error, named by module and build: whole on the page's console, its kind alone on the
 * panel's server.
 */
export function reportModuleError(
  module: Build,
  error: unknown,
  info: Readonly<Record<string, string>> = {},
  ms?: number,
): void {
  console.error(`panel module ${module.id} ${module.version}`, info, error);
  const { id, version } = module;
  void send({ module: id, version, stage: stageOf(info), ms, error: kindOf(error) });
}

/** A part of a module that loaded, and how long it took. */
export function reportModuleLoad(module: Build, stage: 'menu' | 'app', ms: number): void {
  void send({ module: module.id, version: module.version, stage, ms });
}
