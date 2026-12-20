// Place packs (F-93, F-97): the programme link is a plain web address from the pack, never a
// script or another scheme; packs without websites still load.
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { loadPack, safeUrl } from "./places";

const PACK = readFileSync(path.resolve(__dirname, "../../../tests/e2e/fixtures/places-DE-HB.json"), "utf8");

afterEach(() => vi.unstubAllGlobals());

describe("place packs", () => {
  it("keeps only http and https addresses", () => {
    expect(safeUrl("https://kino.example.org/programm")).toBe("https://kino.example.org/programm");
    expect(safeUrl("http://example.org")).toBe("http://example.org/");
    for (const bad of ["javascript:alert(1)", "data:text/html,x", "ftp://example.org", "", 7, null, `https://e.org/${"x".repeat(200)}`]) expect(safeUrl(bad)).toBeNull();
  });

  it("reads websites from the pack, only for the places that have one", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(PACK, { status: 200 })));
    const p = (await loadPack("DE-HB"))!;
    const by = new Map(p.places.map((x) => [x.id, x]));
    expect(by.get("Q1005")!.website).toBe("https://kino.example.org/programm");
    expect(by.get("Q1006")!.website).toBeNull();
    expect(by.get("Q1001")!.website).toBeNull();
  });
});
