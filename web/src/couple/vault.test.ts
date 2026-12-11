import { describe, expect, it } from "vitest";
import { prfKey, seal, takePrf, unseal, withPrf } from "./vault";

describe("vault crypto (M21)", () => {
  it("wraps a 32-byte key into 60 bytes that only the right key opens", async () => {
    const k = crypto.getRandomValues(new Uint8Array(32));
    const wrapping = crypto.getRandomValues(new Uint8Array(32));
    const wrap = await seal(wrapping, k);
    expect(atob(wrap)).toHaveLength(60);
    expect(await unseal(wrapping, wrap)).toEqual(k);
    await expect(unseal(crypto.getRandomValues(new Uint8Array(32)), wrap)).rejects.toThrow();
  });

  it("derives the same key from the same PRF output, a different one otherwise", async () => {
    const out = crypto.getRandomValues(new Uint8Array(32));
    expect(await prfKey(out)).toEqual(await prfKey(out.slice()));
    expect(await prfKey(out)).not.toEqual(await prfKey(crypto.getRandomValues(new Uint8Array(32))));
  });

  it("asks for PRF and takes its output out of the response before it is sent", () => {
    const o = withPrf({ challenge: "x", extensions: { credProps: true } });
    expect(Object.keys(o.extensions)).toEqual(["credProps", "prf"]);
    const first = new Uint8Array([1, 2, 3]).buffer;
    const response = { clientExtensionResults: { prf: { enabled: true, results: { first } }, credProps: { rk: true } } };
    const r = takePrf(response);
    expect(r.enabled).toBe(true);
    expect(r.output).toEqual(new Uint8Array([1, 2, 3]));
    expect(JSON.stringify(response)).not.toContain("prf");
    expect(takePrf({ clientExtensionResults: {} })).toEqual({ output: undefined, enabled: false });
  });
});
