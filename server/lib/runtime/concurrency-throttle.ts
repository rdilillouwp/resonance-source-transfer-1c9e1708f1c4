const MAX_CONCURRENT = 6;

let activeCount = 0;
const waitQueue: Array<() => void> = [];
let lastQueueLogTime = 0;
const QUEUE_LOG_INTERVAL_MS = 2000;

export function getConcurrencyStats(): { active: number; queued: number; max: number } {
  return { active: activeCount, queued: waitQueue.length, max: MAX_CONCURRENT };
}

async function acquire(): Promise<void> {
  if (activeCount < MAX_CONCURRENT) {
    activeCount++;
    return;
  }
  const now = Date.now();
  if (now - lastQueueLogTime >= QUEUE_LOG_INTERVAL_MS) {
    console.log(`[THROTTLE] ${waitQueue.length + 1} call(s) queued (active: ${activeCount}/${MAX_CONCURRENT})`);
    lastQueueLogTime = now;
  }
  return new Promise<void>((resolve) => {
    waitQueue.push(() => {
      activeCount++;
      resolve();
    });
  });
}

function release(): void {
  activeCount--;
  if (waitQueue.length > 0) {
    const next = waitQueue.shift();
    if (next) next();
  }
}

export async function withConcurrencyThrottle<T>(fn: () => Promise<T>): Promise<T> {
  await acquire();
  try {
    return await fn();
  } finally {
    release();
  }
}
