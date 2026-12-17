import { describe, expect, it } from "vitest";
import { settleReaderOperation } from "./closeOperation";

describe("reader close operation", () => {
  it("reports a close operation that rejects without waiting for its timeout", async () => {
    await expect(settleReaderOperation(Promise.reject(new Error("relay unavailable")), 1000))
      .resolves.toMatchObject({ status: "rejected" });
  });

  it("bounds a close operation that never settles", async () => {
    await expect(settleReaderOperation(new Promise(() => {}), 5)).resolves.toEqual({ status: "timeout" });
  });
});
