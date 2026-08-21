import { describe, expect, it, vi } from "vitest";
import { runRequiredSeedsSequentially } from "../../server/lib/boot/required-seeds";

function deferred<T = void>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  const promise = new Promise<T>((promiseResolve) => {
    resolve = promiseResolve;
  });
  return { promise, resolve };
}

describe("runRequiredSeedsSequentially", () => {
  it("does not begin the next database seed until the current seed completes", async () => {
    const firstGate = deferred();
    const secondGate = deferred();
    const started: string[] = [];

    const run = runRequiredSeedsSequentially([
      {
        name: "first",
        run: async () => {
          started.push("first");
          await firstGate.promise;
        },
      },
      {
        name: "second",
        run: async () => {
          started.push("second");
          await secondGate.promise;
        },
      },
    ]);

    expect(started).toEqual(["first"]);
    firstGate.resolve();
    await vi.waitFor(() => expect(started).toEqual(["first", "second"]));
    secondGate.resolve();

    await expect(run).resolves.toEqual([]);
  });

  it("reports a failed seed but continues the serial pass for complete diagnostics", async () => {
    const laterSeed = vi.fn(async () => undefined);

    await expect(runRequiredSeedsSequentially([
      { name: "failed", run: async () => { throw new Error("connection reset"); } },
      { name: "later", run: laterSeed },
    ])).resolves.toEqual([{ name: "failed", reason: "connection reset" }]);

    expect(laterSeed).toHaveBeenCalledOnce();
  });
});