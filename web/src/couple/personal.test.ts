import { describe, expect, it } from "vitest";
import { dataKeyRaw, newPersonalPassphrase, normalize, openVault, openVaultWithKey, personalAuth, sealVault } from "./personal";

describe("personal passphrase (F-07)", () => {
  it("has six words from the list", async () => {
    const words = await newPersonalPassphrase();
    expect(words).toHaveLength(6);
    for (const w of words) expect(w).toMatch(/^[a-z]+$/);
  });

  it("auth value is stable, URL-safe, and independent of spacing and case", async () => {
    const a = await personalAuth("Alpha  bravo-charlie delta echo foxtrot");
    const b = await personalAuth("alpha bravo charlie delta echo foxtrot");
    expect(a).toBe(b);
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(normalize(" A-b  c ")).toBe("a b c");
  });

  it("auth value does not contain or equal the data key material", async () => {
    const p = "alpha bravo charlie delta echo foxtrot";
    const sealed = await sealVault(p, { secret: "x" });
    expect(sealed).not.toContain(await personalAuth(p));
  });

  it("vault round-trips and fails with another passphrase", async () => {
    const sealed = await sealVault("one two three four five six", { sentence: "Ich bleibe" });
    expect(await openVault("one two three four five six", sealed)).toEqual({ sentence: "Ich bleibe" });
    await expect(openVault("six five four three two one", sealed)).rejects.toThrow();
  });

  it("the raw vault key opens the vault and differs from the auth value (M8 key escrow)", async () => {
    const p = "one two three four five six";
    const sealed = await sealVault(p, { sentence: "Ich bleibe" });
    const raw = await dataKeyRaw(p);
    expect(raw).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(raw).not.toBe(await personalAuth(p));
    expect(await openVaultWithKey(raw, sealed)).toEqual({ sentence: "Ich bleibe" });
    await expect(openVaultWithKey(await dataKeyRaw("six five four three two one"), sealed)).rejects.toThrow();
  });
});
