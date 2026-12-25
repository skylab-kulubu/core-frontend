/**
 * Writes that wait on the page or are on their way to core (a deferred undo), for whoever is
 * about to load the page again: the page's own timer and requests die with it.
 */
const senders = new Set<() => void>();
const onTheWay = new Set<Promise<unknown>>();
let failures = 0;

/** How long a reload waits for them; past it the page stays. */
const WAIT_MS = 10_000;

/** `send` is asked to send at once whatever it holds back; the answer takes it off again. */
export function holdsWork(send: () => void): () => void {
  senders.add(send);
  return () => void senders.delete(send);
}

/** A write on its way, until core answered it. */
export function trackWork(work: Promise<unknown>): void {
  onTheWay.add(work);
  work.then(
    () => onTheWay.delete(work),
    () => {
      onTheWay.delete(work);
      failures += 1;
    },
  );
}

/**
 * Call it when a reload is first thought of, and its answer right before the reload: that sends
 * what waits and says whether all of it reached core. False when some of it failed since the
 * first call (the page still has to say so) or core has not answered in time.
 */
export function finishWork(): () => Promise<boolean> {
  const before = failures;
  return async () => {
    for (const send of [...senders]) send();
    let timer: number | undefined;
    const late = new Promise<false>((resolve) => {
      timer = window.setTimeout(() => resolve(false), WAIT_MS);
    });
    const done = Promise.allSettled([...onTheWay]).then(() => true);
    const inTime = await Promise.race([done, late]);
    window.clearTimeout(timer);
    return inTime && failures === before;
  };
}
