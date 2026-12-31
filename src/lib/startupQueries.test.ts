import { describe, expect, test } from "vitest";
import { GET_LIBRARY, GET_LIBRARY_DETAILS, GET_LIBRARY_WORKS } from "./startupQueries";

describe("library work query contract", () => {
  test.each([[GET_LIBRARY, "GET_LIBRARY"], [GET_LIBRARY_WORKS, "GET_LIBRARY_WORKS"]])("includes synced cover identity fields in %s", (query) => {
    expect(query).toMatch(/^\s+url\s*$/m);
    expect(query).toMatch(/^\s+sourceId\s*$/m);
    expect(query).toMatch(/^\s+initialized\s*$/m);
  });

  test.each([[GET_LIBRARY, "GET_LIBRARY"], [GET_LIBRARY_WORKS, "GET_LIBRARY_WORKS"], [GET_LIBRARY_DETAILS, "GET_LIBRARY_DETAILS"]])("asks which cover each work has in %#", (query) => {
    expect(query).toMatch(/^\s+thumbnailUrlLastFetched\s*$/m);
  });
});
