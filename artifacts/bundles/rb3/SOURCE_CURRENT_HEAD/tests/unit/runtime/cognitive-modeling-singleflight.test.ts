import { afterEach, describe, expect, it } from "vitest";
import {
  acquireCognitiveModelingSingleflight,
  getCognitiveModelingSingleflightSizeForTests,
  resetCognitiveModelingSingleflightForTests,
} from "../../../server/lib/runtime/cognitive-modeling-singleflight";

afterEach(() => resetCognitiveModelingSingleflightForTests());

describe("cognitive modeling singleflight", () => {
  it("gives one owner and makes parallel callers join the same flight", async () => {
    const owner = acquireCognitiveModelingSingleflight(42);
    const joined = acquireCognitiveModelingSingleflight(42);

    expect(owner.role).toBe("owner");
    expect(joined.role).toBe("joined");
    expect(getCognitiveModelingSingleflightSizeForTests()).toBe(1);

    let released = false;
    const waiter = joined.role === "joined"
      ? joined.wait().then(() => { released = true; })
      : Promise.reject(new Error("expected joined lease"));

    await Promise.resolve();
    expect(released).toBe(false);
    if (owner.role === "owner") owner.complete();
    await waiter;

    expect(released).toBe(true);
    expect(getCognitiveModelingSingleflightSizeForTests()).toBe(0);
  });

  it("propagates owner failure to joiners and releases the slot", async () => {
    const owner = acquireCognitiveModelingSingleflight(43);
    const joined = acquireCognitiveModelingSingleflight(43);
    const expected = new Error("cognitive owner failed");

    const waiter = joined.role === "joined" ? joined.wait() : Promise.resolve();
    if (owner.role === "owner") owner.fail(expected);

    await expect(waiter).rejects.toBe(expected);
    expect(getCognitiveModelingSingleflightSizeForTests()).toBe(0);
  });

  it("releases the session so a later invocation can become owner", async () => {
    const first = acquireCognitiveModelingSingleflight(44);
    expect(first.role).toBe("owner");
    if (first.role === "owner") first.complete();
    await Promise.resolve();

    const second = acquireCognitiveModelingSingleflight(44);
    expect(second.role).toBe("owner");
  });

  it("does not cross-contaminate different sessions", () => {
    expect(acquireCognitiveModelingSingleflight(1).role).toBe("owner");
    expect(acquireCognitiveModelingSingleflight(2).role).toBe("owner");
    expect(getCognitiveModelingSingleflightSizeForTests()).toBe(2);
  });
});
