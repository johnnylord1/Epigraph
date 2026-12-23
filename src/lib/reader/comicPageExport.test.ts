import { describe, expect, it } from "vitest";
import { comicPageExtension, comicPageFileName } from "./comicPageExport";

describe("comic page export names", () => {
  it("maps picture types to extensions", () => {
    expect(comicPageExtension("image/webp")).toBe("webp");
    expect(comicPageExtension("image/JPEG; charset=binary")).toBe("jpg");
    expect(comicPageExtension("")).toBe("jpg");
  });

  it("builds a file name without reserved characters", () => {
    expect(comicPageFileName('One: "Piece"', "Ch. 1/2", 7, "png")).toBe("One Piece - Ch. 1 2 - p7.png");
    expect(comicPageFileName("", "", 3, "jpg")).toBe("p3.jpg");
  });
});
