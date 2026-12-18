import { describe, expect, it } from "vitest";

// Proves the unit test runner works. Replaced by money.test.ts in milestone 3.
describe("test setup", () => {
  it("runs", () => {
    expect(1n + 1n).toBe(2n);
  });
});
