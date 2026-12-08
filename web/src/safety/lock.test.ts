// M13: unlocking the app lock with fingerprint or face is checked on the device (F-41).
import { createHash, createSign, generateKeyPairSync } from "node:crypto";
import { describe, expect, it } from "vitest";
import { derToRaw, verifyAssertion } from "./lock";

const ORIGIN = "https://paare.example.org";
const RP = "paare.example.org";
const u8 = (b: Buffer) => new Uint8Array(b);

function assertion(opts: { challenge: string; origin?: string; rpId?: string; flags?: number; signer?: ReturnType<typeof generateKeyPairSync> }) {
  const pair = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const signWith = opts.signer ?? pair;
  const authData = Buffer.concat([createHash("sha256").update(opts.rpId ?? RP).digest(), Buffer.from([opts.flags ?? 0x05]), Buffer.from([0, 0, 0, 1])]);
  const cd = Buffer.from(JSON.stringify({ type: "webauthn.get", challenge: opts.challenge, origin: opts.origin ?? ORIGIN }));
  const s = createSign("SHA256");
  s.update(Buffer.concat([authData, createHash("sha256").update(cd).digest()]));
  return {
    authData: u8(authData),
    clientDataJSON: u8(cd),
    signature: u8(s.sign(signWith.privateKey)),
    spki: u8(pair.publicKey.export({ format: "der", type: "spki" })),
    challenge: opts.challenge,
    origin: ORIGIN,
    rpId: RP,
  };
}

describe("biometric unlock (F-41)", () => {
  it("accepts a valid, user-verified answer to our challenge", async () => {
    expect(await verifyAssertion(assertion({ challenge: "abc" }))).toBe(true);
  });

  it("rejects another challenge, site, missing verification or a foreign key", async () => {
    expect(await verifyAssertion({ ...assertion({ challenge: "abc" }), challenge: "xyz" })).toBe(false);
    expect(await verifyAssertion(assertion({ challenge: "abc", origin: "https://evil.example.com" }))).toBe(false);
    expect(await verifyAssertion(assertion({ challenge: "abc", rpId: "evil.example.com" }))).toBe(false);
    expect(await verifyAssertion(assertion({ challenge: "abc", flags: 0x01 }))).toBe(false);
    expect(await verifyAssertion(assertion({ challenge: "abc", signer: generateKeyPairSync("ec", { namedCurve: "P-256" }) }))).toBe(false);
  });

  it("converts DER signatures with and without leading zeros", () => {
    const r = new Uint8Array(32).fill(0x81);
    const der = new Uint8Array([0x30, 0x45, 0x02, 0x21, 0x00, ...r, 0x02, 0x20, ...new Uint8Array(32).fill(0x11)]);
    const raw = derToRaw(der)!;
    expect(raw.slice(0, 32)).toEqual(r);
    expect(raw.slice(32)).toEqual(new Uint8Array(32).fill(0x11));
    const short = derToRaw(new Uint8Array([0x30, 0x06, 0x02, 0x01, 0x05, 0x02, 0x01, 0x07]))!;
    expect(short[31]).toBe(5);
    expect(short[63]).toBe(7);
    expect(derToRaw(new Uint8Array([0x31, 0]))).toBeNull();
  });
});
