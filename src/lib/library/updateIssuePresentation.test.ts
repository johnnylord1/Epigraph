import { beforeEach, describe, expect, it } from "vitest";
import { applyAppLanguage } from "../i18n/runtime";
import { affectedWorkCount, libraryUpdateFailureText, libraryUpdateIssueSourceName } from "./updateIssuePresentation";

describe("library update failures", () => {
  beforeEach(() => applyAppLanguage("en"));

  it("counts the works behind the failures, not the failures", () => {
    expect(affectedWorkCount([{ title: "Work" }, { title: "Source", affectedCount: 40 }, { title: "Work", affectedCount: 0 }])).toBe(42);
  });

  it("tells why in the app's language instead of the server's words", () => {
    const wrapped = (cause: string) => libraryUpdateFailureText(new Error(`Exception while fetching data (/fetchChapters) : ${cause}`));
    expect(wrapped("CEF is disabled")).toBe("This source only works with a built-in browser, which Epigraph does not use.");
    expect(wrapped("No chapters found")).toBe("The source lists no chapters for this title.");
    expect(wrapped("HTTP error 404")).toBe("The source no longer has this page.");
    expect(wrapped("timeout")).toBe("The source took too long to answer.");
    expect(wrapped("java.lang.NullPointerException")).toBe("The source answered with an error.");
    applyAppLanguage("pt-BR");
    expect(wrapped("CEF is disabled")).toContain("navegador embutido");
  });

  it("never names a source by its number, also in failures saved before", () => {
    expect(libraryUpdateIssueSourceName({ sourceId: "7", sourceName: "MangaDex (EN)" })).toBe("MangaDex (EN)");
    expect(libraryUpdateIssueSourceName({ sourceId: "2292947733994124621", sourceName: "2292947733994124621" })).toBe("Source not installed");
  });
});
