import { describe, expect, test } from "vitest";
import { GET_LIBRARY, GET_LIBRARY_WORKS } from "./startupQueries";

describe("library work query contract", () => {
  test.each([[GET_LIBRARY, "GET_LIBRARY"], [GET_LIBRARY_WORKS, "GET_LIBRARY_WORKS"]])("includes synced cover identity fields in %s", (query) => {
    expect(query).toMatch(/^\s+url\s*$/m);
    expect(query).toMatch(/^\s+sourceId\s*$/m);
    expect(query).toMatch(/^\s+initialized\s*$/m);
  });
});
