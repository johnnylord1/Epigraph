import { beforeEach, describe, expect, it } from "vitest";
import { applyAppLanguage } from "../i18n/runtime";
import { libraryUpdateIssueSourceName } from "./updateIssuePresentation";

describe("library update failures", () => {
  beforeEach(() => applyAppLanguage("en"));

  it("never names a source by its number, also in failures saved before", () => {
    expect(libraryUpdateIssueSourceName({ sourceId: "7", sourceName: "MangaDex (EN)" })).toBe("MangaDex (EN)");
    expect(libraryUpdateIssueSourceName({ sourceId: "2292947733994124621", sourceName: "2292947733994124621" })).toBe("Source not installed");
  });
});
