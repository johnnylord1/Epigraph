// @vitest-environment jsdom
import { describe, expect, test } from "vitest";
import { NO_NOVEL_TEXT_CLEANUP, cleanNovelHtml, plainLetters, splitParagraphText } from "./novelTextCleanup";

describe("novel text cleanup", () => {
  test("turns stylized letters into plain ones and leaves other scripts alone", () => {
    expect(plainLetters("𝒇𝓻𝓮𝓮 𝙬𝙚𝙗𝙣𝙤𝙫𝙚𝙡 ｃｏｍ ①")).toBe("free webnovel com 1");
    expect(plainLetters("こんにちは！ 今日は？")).toBe("こんにちは！ 今日は？");
    expect(plainLetters("می\u200Cخواهم")).toBe("می\u200Cخواهم");
    expect(plainLetters("👩\u200D💻 🇧🇷")).toBe("👩\u200D💻 🇧🇷");
    expect(plainLetters("hid\u200Bden\uFEFF")).toBe("hidden");
  });

  test("splits a long paragraph at sentence ends into pieces of at least the word count", () => {
    expect(splitParagraphText("One two three. Four five. Six seven eight. Nine.", 3)).toEqual(["One two three.", "Four five. Six seven eight.", "Nine."]);
    expect(splitParagraphText("Short one. Two.", 3)).toEqual(["Short one. Two."]);
    expect(splitParagraphText("no sentence end in a very long line here", 3)).toEqual(["no sentence end in a very long line here"]);
  });

  test("cleans the chapter html only for the options turned on", () => {
    const html = '<p class="x">One two three. Four five six.</p><p>Keep <em>this</em> whole. Even if long.</p><img src="a.png"><p>𝐁𝐨𝐥𝐝</p>';
    expect(cleanNovelHtml(html, NO_NOVEL_TEXT_CLEANUP)).toBe(html);
    const cleaned = cleanNovelHtml(html, { splitWords: 3, plainLetters: true, blockImages: true });
    expect(cleaned).toBe('<p class="x">One two three.</p><p class="x">Four five six.</p><p>Keep <em>this</em> whole. Even if long.</p><p>Bold</p>');
  });
});
