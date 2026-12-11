import { describe, expect, it } from "vitest";
import de from "./locales/de.json";
import en from "./locales/en.json";
import fr from "./locales/fr.json";
import { EXTRA_PAGES } from "./router";

describe("page titles", () => {
  it("every page has a title in every language", () => {
    for (const lang of [de, en, fr] as { pages: Record<string, string> }[]) {
      for (const id of Object.values(EXTRA_PAGES)) expect(lang.pages[id], id).toBeTruthy();
    }
  });
});
