import QRCode from "qrcode";
import { describe, expect, it, vi } from "vitest";
import { buildSyncdQrDataUrl, decodeSyncdQrDataUrl, syncdPairingLink } from "./syncdQr";

describe("buildSyncdQrDataUrl in the browser", () => {
  const bundle = JSON.stringify({ version: 1, pairingCode: "000000", syncdBaseUrl: "https://192.0.2.10:4777" });

  it("draws the library's own image without a canvas on the graphics card", async () => {
    const expected = await QRCode.toDataURL(syncdPairingLink(bundle), {
      errorCorrectionLevel: "L", margin: 4, scale: 8, color: { dark: "#000000ff", light: "#ffffffff" },
    });
    const getContext = vi.spyOn(HTMLCanvasElement.prototype, "getContext");
    const image = await buildSyncdQrDataUrl(bundle);
    expect(getContext.mock.calls[0]).toEqual(["2d", { willReadFrequently: true }]);
    expect(new Set(getContext.mock.contexts).size).toBe(1);
    getContext.mockRestore();

    expect(image).toBe(expected);
    expect(await decodeSyncdQrDataUrl(image)).toBe(bundle);
  });
});
