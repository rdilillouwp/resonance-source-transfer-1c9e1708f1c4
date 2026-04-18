// Boot-hygiene background lifecycle (task #762).
//
// Classification of startup work:
//   - required-before-bind: required for serving correct data on the first request
//     (e.g. seedDatabase, seedEfRegistry, seedProtocolTiers, seedSubscriptionPlans,
//     seedCreditPacks). These are awaited in `server/index.ts` BEFORE httpServer.listen.
//   - safe-after-bind-deferred: integrity sweeps, orphan cleanup, recovery, schema
//     migrations, and recurring watchdogs. They do not need to complete before the
//     listener accepts connections, but they must not start running concurrently
//     with route registration (which would race with module-init order).
//   - background-recurring: setInterval workers (rate-limit cleaner, watchdog,
//     pool health). Same as deferred — they should only begin after bind.
//
// `bindGate` is a single shared promise. All deferred startup work in routes.ts
// (and elsewhere) `await bindGate` at the top of its IIFE / before setting up
// its setInterval, so it cannot run until index.ts calls `signalBound()` after
// httpServer.listen() succeeds. This guarantees background work is "clearly
// marked background mode that does not affect served data".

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
