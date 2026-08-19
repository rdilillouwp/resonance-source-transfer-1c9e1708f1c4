// Boot-hygiene background lifecycle (task #762).
//
// Classification of startup work:
//   - required-before-traffic: required for serving correct data on the first request
//     (e.g. seedDatabase, seedEfRegistry, seedProtocolTiers, seedSubscriptionPlans,
//     seedCreditPacks, exact billing reconciliation). The socket may bind behind
//     a liveness-only gate, but these are awaited before application traffic.
//   - safe-after-ready-deferred: integrity sweeps, orphan cleanup, recovery, schema
//     migrations, and recurring watchdogs. They do not need to complete before the
//     liveness listener opens, but they must not start until critical startup
//     checks finish and normal traffic is enabled.
//   - background-recurring: setInterval workers (rate-limit cleaner, watchdog,
//     pool health). Same as deferred — they begin only after ready/release.
//
// `bindGate` is a single shared promise. All deferred startup work in routes.ts
// (and elsewhere) `await bindGate` at the top of its IIFE / before setting up
// its setInterval, so it cannot run until index.ts calls `signalBound()` after
// all critical startup checks succeed. This guarantees background work is
// clearly marked and cannot race the liveness-only startup window.

let resolveBindGate: () => void = () => {};
let isBound = false;

export const bindGate: Promise<void> = new Promise<void>((resolve) => {
  resolveBindGate = resolve;
});

export function signalBound(): void {
  if (isBound) return;
  isBound = true;
  console.log("[BOOT-BG] bindGate released — background workers may now start.");
  resolveBindGate();
}

export function isServerBound(): boolean {
  return isBound;
}
