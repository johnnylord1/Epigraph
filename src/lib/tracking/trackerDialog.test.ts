import { describe, expect, it } from "vitest";
import { isNoScore, scoreText, trackerFormatLabel, trackerStatusLabel, trackerYear } from "./trackerDialog";

const translate = (key: string) => `<${key}>`;

describe("tracker dialog values", () => {
  it("knows every way a tracker says it has no score", () => {
    for (const score of [null, undefined, "", "-", "\u2013", "0", "0.0", "0 \u2605"]) expect(isNoScore(score)).toBe(true);
    for (const score of ["1", "8.5", "84", "3 \u2605", "0.5"]) expect(isNoScore(score)).toBe(false);
  });

  it("drops the star a tracker adds to its score", () => {
    expect(scoreText("4 \u2605")).toBe("4");
    expect(scoreText("8.5")).toBe("8.5");
  });

  it("translates the statuses trackers share and keeps the others", () => {
    expect(trackerStatusLabel("Reading", translate)).toBe("<tracking.status.reading>");
    expect(trackerStatusLabel("On hold", translate)).toBe("<tracking.status.onHold>");
    expect(trackerStatusLabel("PLAN_TO_READ", translate)).toBe("<tracking.status.planToRead>");
    expect(trackerStatusLabel("Re-reading", translate)).toBe("<tracking.status.rereading>");
    expect(trackerStatusLabel("Waiting for volume", translate)).toBe("Waiting for volume");
  });

  it("names the format in words", () => {
    expect(trackerFormatLabel("MANGA", translate)).toBe("<taste.formatManga>");
    expect(trackerFormatLabel("ONE_SHOT", translate)).toBe("One shot");
    expect(trackerFormatLabel("  ", translate)).toBeNull();
    expect(trackerFormatLabel(null, translate)).toBeNull();
  });

  it("finds the year in any date", () => {
    expect(trackerYear("2018-12-03")).toBe("2018");
    expect(trackerYear("Dec 3, 1997")).toBe("1997");
    expect(trackerYear("12/03")).toBeNull();
  });
});
