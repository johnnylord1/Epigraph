import { afterEach, describe, expect, it, vi } from "vitest";
import { dateFormatter, displayNames, listFormatter, numberFormatter, relativeTimeFormatter } from "./intlCache";

afterEach(() => vi.restoreAllMocks());

describe("intlCache", () => {
  it("builds one formatter per locale and options", () => {
    expect(dateFormatter("en", { month: "short" })).toBe(dateFormatter("en", { month: "short" }));
    expect(dateFormatter("en", { month: "short" })).not.toBe(dateFormatter("en", { month: "long" }));
    expect(dateFormatter("en", { month: "short" })).not.toBe(dateFormatter("pt-BR", { month: "short" }));
    expect(displayNames("en", "language")).not.toBe(displayNames("en", "region"));
  });

  it("formats exactly like a formatter built for the call", () => {
    const date = new Date(2026, 9, 4);
    expect(dateFormatter("pt-BR", { month: "short", day: "numeric" }).format(date))
      .toBe(new Intl.DateTimeFormat("pt-BR", { month: "short", day: "numeric" }).format(date));
    expect(numberFormatter("de", { maximumFractionDigits: 1 }).format(1234.56)).toBe("1.234,6");
    expect(numberFormatter(undefined).format(1234)).toBe(new Intl.NumberFormat().format(1234));
    expect(listFormatter("en", { style: "long", type: "conjunction" }).format(["a", "b"])).toBe("a and b");
    expect(relativeTimeFormatter("en", { numeric: "auto" }).format(-1, "day")).toBe("yesterday");
    expect(displayNames("en", "language").of("ja")).toBe("Japanese");
  });

  it("builds a new date formatter when the time zone changes", () => {
    const offset = vi.spyOn(Date.prototype, "getTimezoneOffset").mockReturnValue(180);
    const before = dateFormatter("en", { hour: "numeric" });
    offset.mockReturnValue(-60);
    expect(dateFormatter("en", { hour: "numeric" })).not.toBe(before);
  });

  it("does not keep a locale that fails", () => {
    expect(() => displayNames("not a locale", "language")).toThrow(RangeError);
    expect(() => displayNames("not a locale", "language")).toThrow(RangeError);
  });
});
