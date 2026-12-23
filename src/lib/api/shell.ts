import type { PanelModule } from '@/lib/modules/registry';
import { coreFetch } from './core';

/**
 * One app the person may open, as core's GET /v1/users/me/shell lists it
 * (core docs/shell.md, catalogue config/shell-apps.json).
 */
export type ShellApp = {
  /** `admin`, `forms`, `notify`, `mail`, `account`, … */
  id: string;
  name: string;
  description?: string;
  /** A lucide icon's kebab-case name (`shield-check`); nav-icons.ts CONSOLE_ICON. */
  icon?: string;
  /** The app's address in this deployment. */
  url: string;
  /** Its admin pages as a module the panel loads; core sends it only to who may open the app. */
  module?: PanelModule;
};

/** How long the launcher waits for core before it keeps the consoles it had. */
export const SHELL_TIMEOUT_MS = 2_000;

function timeoutSignal(ms: number): AbortSignal | undefined {
  return typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
    ? AbortSignal.timeout(ms)
    : undefined;
}

export const shellApi = {
  /**
   * The header every SKY LAB console shows: `{ apps, profilePicture }`. The panel reads `apps`
   * only; its photo still comes from /api/auth/me (core GET /v1/users/me).
   */
  get: () => coreFetch<unknown>('/v1/users/me/shell', { signal: timeoutSignal(SHELL_TIMEOUT_MS) }),
};
