const MAX_CONCURRENT = 3;

let activeCount = 0;
const waitQueue: Array<() => void> = [];

export function getConcurrencyStats(): { active: number; queued: number; max: number } {
  return { active: activeCount, queued: waitQueue.length, max: MAX_CONCURRENT };
}

async function acquire(): Promise<void> {
  if (activeCount < MAX_CONCURRENT) {
    activeCount++;
    return;
  }
  const queuePosition = waitQueue.length + 1;
  console.log(`[THROTTLE] Call queued at position ${queuePosition} (active: ${activeCount}/${MAX_CONCURRENT})`);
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
