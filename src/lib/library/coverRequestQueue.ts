type CoverRequest = { visible: boolean; started: boolean; start: () => void; promise: Promise<unknown> };

const BACKGROUND_AT_ONCE = 16;
/** A cover that takes longer than this is usually waiting for a site that is gone; it no longer holds up others. */
const HOLDS_PLACE_MS = 2000;

/**
 * The order in which covers are asked of the server. It answers a screenful quickly, but every cover asked for at
 * the same time takes from that, so the covers on screen go at once and the others follow a few at a time.
 */
export function createCoverRequestQueue() {
  const requests = new Map<string, CoverRequest>();
  const waiting: string[] = [];
  let visibleRunning = 0;
  let backgroundRunning = 0;

  function pump() {
    while (waiting.length && visibleRunning === 0 && backgroundRunning < BACKGROUND_AT_ONCE) {
      const request = requests.get(waiting.shift()!);
      if (request && !request.started) request.start();
    }
  }

  /** Asks for a cover once: asking again while it is on its way shares the answer, and `visible` moves it ahead. */
  function ask<T>(key: string, visible: boolean, run: () => Promise<T>): Promise<T> {
    const known = requests.get(key);
    if (known) {
      if (visible) promote(key);
      return known.promise as Promise<T>;
    }
    let settle!: (value: Promise<T>) => void;
    const promise = new Promise<T>((resolve) => { settle = resolve; });
    const request: CoverRequest = {
      visible,
      started: false,
      promise,
      start() {
        request.started = true;
        const onScreen = request.visible;
        if (onScreen) visibleRunning += 1;
        else backgroundRunning += 1;
        let holding = true;
        const release = () => {
          if (!holding) return;
          holding = false;
          if (onScreen) visibleRunning -= 1;
          else backgroundRunning -= 1;
          pump();
        };
        const timer = setTimeout(release, HOLDS_PLACE_MS);
        const answer = run();
        settle(answer);
        const finish = () => {
          clearTimeout(timer);
          requests.delete(key);
          release();
        };
        answer.then(finish, finish);
      },
    };
    requests.set(key, request);
    if (visible) request.start();
    else {
      waiting.push(key);
      pump();
    }
    return promise;
  }

  /** A cover that waited its turn came on screen. */
  function promote(key: string) {
    const request = requests.get(key);
    if (!request || request.started) return;
    request.visible = true;
    request.start();
  }

  return { ask, promote };
}
