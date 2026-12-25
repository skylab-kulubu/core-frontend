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

/** One person's; every page of theirs together. */
export const MAX_EVENTS_PER_PERSON = 60;
/** Everyone's: what this process asks core for reports in a minute. */
export const MAX_EVENTS_PER_MINUTE = 600;
export const MAX_KEPT = 5_000;
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

/** From when on nothing is missing: the start, or the oldest event left once MAX_KEPT was passed. */
let completeFrom = Date.now();
let kept: { at: number; event: ModuleEvent }[] = [];
const freshMinute = (start = 0) => ({
  start,
  count: 0,
  dropped: 0,
  people: new Map<string, number>(),
});
let minute = freshMinute();

/**
 * Whether one more event of this person fits the minute; how many did not is logged with the next
 * minute's first. The person is held for the minute alone and never logged.
 */
export function takeModuleEventSlot(personId: string, now = Date.now()): boolean {
  if (now - minute.start >= MINUTE) {
    if (minute.dropped) console.warn(`panel-module dropped=${minute.dropped}`);
    minute = freshMinute(now);
  }
  const own = minute.people.get(personId) ?? 0;
  if (own >= MAX_EVENTS_PER_PERSON || minute.count >= MAX_EVENTS_PER_MINUTE) {
    minute.dropped += 1;
    return false;
  }
  minute.count += 1;
  minute.people.set(personId, own + 1);
  return true;
}

export function noteModuleEvent(event: ModuleEvent, now = Date.now()): void {
  const line = `panel-module ${JSON.stringify(event)}`;
  if (event.error) console.warn(line);
  else console.info(line);
  kept = [...kept.filter(({ at }) => now - at < DAY), { at: now, event }];
  if (kept.length > MAX_KEPT) {
    kept = kept.slice(-MAX_KEPT);
    completeFrom = kept[0].at;
  }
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
  return { since: new Date(Math.max(completeFrom, now - DAY)).toISOString(), modules };
}

/** Test hook: nothing kept, a fresh minute. */
export function forgetModuleEvents(): void {
  kept = [];
  completeFrom = Date.now();
  minute = freshMinute();
}
