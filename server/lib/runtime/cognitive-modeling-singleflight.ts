/**
 * Per-process session-level singleflight for cognitive modeling.
 *
 * advanceSession can be invoked concurrently for members of a parallel phase
 * group. Each invocation may observe the same persisted "no result yet" state.
 * This lease makes exactly one invocation the owner and forces all peers to
 * await that owner's durable result instead of spending duplicate provider
 * calls or writing duplicate timeout events.
 */

export type CognitiveModelingLease =
  | {
      role: "owner";
      complete: () => void;
      fail: (error: unknown) => void;
    }
  | {
      role: "joined";
      wait: () => Promise<void>;
    };

interface DeferredFlight {
  promise: Promise<void>;
  resolve: () => void;
  reject: (error: unknown) => void;
}

const flights = new Map<number, DeferredFlight>();

export function acquireCognitiveModelingSingleflight(sessionId: number): CognitiveModelingLease {
  const existing = flights.get(sessionId);
  if (existing) {
    return {
      role: "joined",
      wait: () => existing.promise,
    };
  }

  let resolve!: () => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  // A flight can fail before any peer joins. Attach a no-op rejection observer
  // so Node does not report an unhandled rejection; joiners still await the
  // original promise and receive the same error.
  promise.catch(() => {});

  const flight: DeferredFlight = { promise, resolve, reject };
  flights.set(sessionId, flight);
  let settled = false;

  const cleanup = () => {
    if (flights.get(sessionId) === flight) flights.delete(sessionId);
  };

  return {
    role: "owner",
    complete: () => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve();
    },
    fail: (error: unknown) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(error);
    },
  };
}

/** Test-only observability. */
export function getCognitiveModelingSingleflightSizeForTests(): number {
  return flights.size;
}

/** Test-only cleanup. Never call from production runtime paths. */
export function resetCognitiveModelingSingleflightForTests(): void {
  for (const flight of flights.values()) {
    flight.resolve();
  }
  flights.clear();
}
