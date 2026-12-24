import {
  isLoading,
  type ModuleEvent,
  type ModuleHealth,
  type ModuleHealthAnswer,
} from './telemetry';

/**
 * The modules' events on the panel's server: one line each in the container's log
 * (`panel-module {...}`), and the last 24 hours in this process's memory for the overview's line.
 * The memory starts empty after a deploy; the log keeps what came before.
 */

export const MAX_EVENTS_PER_MINUTE = 120;
const MAX_KEPT = 5_000;
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

const startedAt = Date.now();
let kept: { at: number; event: ModuleEvent }[] = [];
let minute = { start: 0, count: 0, dropped: 0 };

/** Whether one more event fits this minute; how many did not is logged with the next minute's first. */
export function takeModuleEventSlot(now = Date.now()): boolean {
  if (now - minute.start >= MINUTE) {
    if (minute.dropped) console.warn(`panel-module dropped=${minute.dropped}`);
    minute = { start: now, count: 0, dropped: 0 };
  }
  if (minute.count >= MAX_EVENTS_PER_MINUTE) {
    minute.dropped += 1;
    return false;
  }
  minute.count += 1;
  return true;
}

export function noteModuleEvent(event: ModuleEvent, now = Date.now()): void {
  const line = `panel-module ${JSON.stringify(event)}`;
  if (event.error) console.warn(line);
  else console.info(line);
  kept = [...kept.filter(({ at }) => now - at < DAY), { at: now, event }].slice(-MAX_KEPT);
}

function median(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle] : Math.round((sorted[middle - 1] + sorted[middle]) / 2);
}

export function moduleHealth(now = Date.now()): ModuleHealthAnswer {
  const recent = kept.filter(({ at }) => now - at < DAY);
  const ids = [...new Set(recent.map(({ event }) => event.module))].sort();
  const modules = ids.map((module): ModuleHealth => {
    const own = recent.filter(({ event }) => event.module === module);
    const loads = own.filter(({ event }) => isLoading(event.stage));
    const failed = own.filter(({ event }) => event.error);
    const last = failed.at(-1);
    return {
      module,
      loads: loads.length,
      failedLoads: loads.filter(({ event }) => event.error).length,
      errors: own.length - loads.length,
      medianMs: median(loads.flatMap(({ event }) => (event.error ? [] : (event.ms ?? [])))),
      last: last
        ? {
            at: new Date(last.at).toISOString(),
            version: last.event.version,
            stage: last.event.stage,
            error: last.event.error!,
          }
        : null,
    };
  });
  return { since: new Date(Math.max(startedAt, now - DAY)).toISOString(), modules };
}

/** Test hook: nothing kept, a fresh minute. */
export function forgetModuleEvents(): void {
  kept = [];
  minute = { start: 0, count: 0, dropped: 0 };
}
