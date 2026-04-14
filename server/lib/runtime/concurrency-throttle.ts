function readEnvInt(name: string, defaultValue: number, min = 1): number {
  const raw = process.env[name];
  if (raw === undefined || raw === "") return defaultValue;
  const parsed = parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed < min) {
    console.warn(`[THROTTLE] Invalid value for ${name} ("${raw}") — using default ${defaultValue}`);
    return defaultValue;
  }
  return parsed;
}

const MAX_CONCURRENT = readEnvInt("MAX_CONCURRENT_AI_CALLS", 4);
const QUEUE_TIMEOUT_MS = readEnvInt("THROTTLE_QUEUE_TIMEOUT_MS", 120000);

let activeCount = 0;
const waitQueue: Array<{ resolve: () => void; reject: (err: Error) => void }> = [];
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
  return new Promise<void>((resolve, reject) => {
    let settled = false;

    const entry = {
      resolve: () => {
        if (settled) return;
        settled = true;
        clearTimeout(timeoutId);
        activeCount++;
        resolve();
      },
      reject: (err: Error) => {
        if (settled) return;
        settled = true;
        reject(err);
      },
    };

    const timeoutId = setTimeout(() => {
      const idx = waitQueue.indexOf(entry);
      if (idx !== -1) waitQueue.splice(idx, 1);
      entry.reject(
        Object.assign(
          new Error(`Throttle queue wait timed out after ${QUEUE_TIMEOUT_MS}ms — too many concurrent AI calls. Please retry shortly.`),
          { retryable: true }
        )
      );
    }, QUEUE_TIMEOUT_MS);

    waitQueue.push(entry);
  });
}

function release(): void {
  activeCount--;
  if (waitQueue.length > 0) {
    const next = waitQueue.shift();
    if (next) next.resolve();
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
