import { describe, expect, it } from "vitest";
import { defaultSettings } from "../solo/reducer";
import { soloConfigReduce, soloView } from "./solo";
import type { SoloSettings } from "../solo/db";

const apply = (s: SoloSettings, ...actions: Parameters<typeof soloConfigReduce>[1][]) =>
  actions.reduce((acc, a) => ({ ...acc, ...soloConfigReduce(acc, a, 1000, "Testperson") }), s);

describe("solo configuration (F-03, F-81)", () => {
  it("the test partner agrees at once, but consent is still needed (N-01)", () => {
    const s = defaultSettings("seed");
    expect(() => soloConfigReduce(s, { kind: "propose", field: "dynamic", value: { kind: "equal" } }, 1, "T")).toThrow("consent_required");
    const next = apply(s, { kind: "consent", step: "dynamic", granted: true }, { kind: "propose", field: "dynamic", value: { kind: "equal" } });
    expect(soloView(next, "Du", "Testperson").shared.dynamic).toEqual({ kind: "equal" });
    const revoked = apply(next, { kind: "consent", step: "dynamic", granted: false });
    expect(soloView(revoked, "Du", "Testperson").shared.dynamic).toBeUndefined();
  });

  it("versions the lock once finished", () => {
    const s = apply(defaultSettings("seed"), { kind: "name", name: "Robin" }, { kind: "finish" }, { kind: "profile", patch: { nickname: "Rob" } });
    expect(s.config?.versions.map((v) => v.names)).toEqual([
      ["Rob", "Testperson"],
      ["Robin", "Testperson"],
    ]);
  });
});
