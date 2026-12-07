import { describe, expect, it } from "vitest";
import { FailureLimiter } from "./ratelimit.js";

describe("FailureLimiter (N-06)", () => {
  it("blocks after the allowed failures and forgets addresses after the window, even if they never return", () => {
    let t = 0;
    const l = new FailureLimiter({ perKey: 2, global: 100, windowMs: 15 * 60_000, now: () => t });
    l.fail("198.51.100.1");
    l.fail("198.51.100.1");
    l.fail("198.51.100.2");
    expect(l.blocked("198.51.100.1")).toBe(true);
    expect(l.blocked("198.51.100.3")).toBe(false);
    expect(l.size).toBe(2);
    t += 16 * 60_000;
    // Another address asks: the old ones are gone from memory.
    expect(l.blocked("198.51.100.3")).toBe(false);
    expect(l.size).toBe(0);
  });
});
