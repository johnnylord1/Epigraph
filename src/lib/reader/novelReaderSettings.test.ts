import { describe, expect, it } from "vitest";
import { resolveBookReaderLook, resolveNovelReaderSettings } from "./novelReaderSettings";

describe("novel reader settings", () => {
  it("keeps today's rendering for unset fields and exposes stable defaults", () => {
    expect(resolveNovelReaderSettings({})).toEqual({
      colorFilter: "off",
      customColors: true,
      legacyCustomColorBehavior: true,
      customTextColor: "#ffffff",
      customBackgroundColor: "#131316",
      customTint: false,
      customTintColor: "#E8A23C",
      customTintOpacity: 0.4,
      customTintBlend: "multiply",
      sourceFonts: true,
    });
  });

  it("resolves explicit switches and sanitizes tint settings", () => {
    expect(resolveNovelReaderSettings({
      novelColorFilter: "invert",
      novelCustomColors: false,
      novelCustomTint: true,
      novelCustomTintColor: "#aabbcc",
      novelCustomTintOpacity: 1.25,
      novelCustomTintBlend: "screen",
      novelSourceFonts: false,
    })).toMatchObject({
      colorFilter: "invert",
      customColors: false,
      legacyCustomColorBehavior: false,
      customTint: true,
      customTintColor: "#aabbcc",
      customTintOpacity: 1,
      customTintBlend: "screen",
      sourceFonts: false,
    });

    expect(resolveNovelReaderSettings({ novelCustomTintOpacity: -1, novelCustomTintColor: "url(javascript:alert(1))", novelCustomTintBlend: "invalid" as never }))
      .toMatchObject({ customTintOpacity: 0, customTintColor: "#E8A23C", customTintBlend: "multiply" });
  });

  it("keeps the book look apart from the novel look", () => {
    const settings = { novelColorFilter: "gray", novelCustomTint: true, bookColorFilter: "sepia", bookCustomTintOpacity: 2 } as const;
    expect(resolveBookReaderLook(settings)).toEqual({
      colorFilter: "sepia",
      customTint: false,
      customTintColor: "#E8A23C",
      customTintOpacity: 1,
      customTintBlend: "multiply",
    });
    expect(resolveNovelReaderSettings(settings)).toMatchObject({ colorFilter: "gray", customTint: true });
  });
});
