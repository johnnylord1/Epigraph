import { describe, expect, it } from "vitest";
import { CompatibilityProfileV21 } from "../../manga/runtime/compatibility";
import { evaluateRuntimeContract, INTROSPECTION_OPERATION } from "../../manga/runtime/schema";
import { mockGraphql } from "./graphql";

describe("browser development GraphQL mocks", () => {
  it("returns a valid runtime contract introspection payload", async () => {
    const data = await mockGraphql<Record<string, any>>(INTROSPECTION_OPERATION.document);

    expect(data.__schema.queryType.name).toBe("Query");
    expect(data.__schema.mutationType.name).toBe("Mutation");
    expect(data.__schema.types).not.toEqual([]);

    const schema = INTROSPECTION_OPERATION.decode(data);
    const profile = new CompatibilityProfileV21();
    expect(schema).toMatchObject({ queryType: "Query", mutationType: "Mutation" });
    expect(evaluateRuntimeContract(schema, profile.contract).compatible).toBe(true);
  });

  it("returns mock sources, extensions, and Discover results in Suwayomi shapes", async () => {
    const profile = new CompatibilityProfileV21();
    const sourcesPayload = await mockGraphql<Record<string, any>>(profile.operations.listSources.document);
    const extensionsPayload = await mockGraphql<Record<string, any>>(profile.operations.listExtensions.document);
    const discoverPayload = await mockGraphql<Record<string, any>>(profile.operations.search.document, {
      source: "1",
      type: "POPULAR",
      page: 1,
    });

    expect(profile.operations.listSources.decode(sourcesPayload)).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: "1", displayName: "Epigraph Mock Press" })]),
    );
    expect(profile.operations.listExtensions.decode(extensionsPayload)).toEqual(
      expect.arrayContaining([expect.objectContaining({ packageName: expect.any(String), name: expect.any(String) })]),
    );
    expect(profile.operations.search.decode(discoverPayload).items).toEqual(
      expect.arrayContaining([expect.objectContaining({ title: "Ironbound Meridian", sourceId: "1" })]),
    );
  });
});
