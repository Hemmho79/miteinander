import { describe, expect, it } from "vitest";
import { WORDLIST_EN } from "./wordlist-en.js";

describe("passphrase word list (F-07)", () => {
  it("has at least 7,776 distinct words", () => {
    expect(new Set(WORDLIST_EN).size).toBe(WORDLIST_EN.length);
    expect(WORDLIST_EN.length).toBeGreaterThanOrEqual(7776);
  });
  it("words are letters only, so six words always stay six words after normalisation", () => {
    expect(WORDLIST_EN.filter((w) => !/^[a-z]+$/.test(w))).toEqual([]);
  });
});
