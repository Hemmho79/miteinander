// Configuration in solo mode (F-03): same rules as for couples, but the test partner agrees at once.
import {
  applyProfilePatch,
  CONSENT_STEPS,
  lockName,
  OWN_FIELD_STEP,
  SHARED_FIELD_STEP,
  SHARED_FIELDS,
  stripStep,
  validateProfilePatch,
  validateShared,
  type ConfigView,
  type ConsentStep,
  type OwnProfile,
  type SharedField,
  type SharedValues,
} from "../../../server/src/shared/config";
import type { SoloConfig, SoloSettings } from "../solo/db";

export const emptySoloConfig = (): SoloConfig => ({ profile: {}, consents: {}, shared: {}, done: false, versions: [] });

export function soloView(s: SoloSettings, fallbackName: string, partnerFallback: string): ConfigView {
  const c = s.config ?? emptySoloConfig();
  const pronouns = s.partnerPronouns.trim();
  return {
    me: {
      name: s.myName || fallbackName,
      profile: c.profile,
      consents: Object.fromEntries(CONSENT_STEPS.map((k) => [k, Boolean(c.consents[k])])) as Record<ConsentStep, boolean>,
      done: c.done,
    },
    partner: { name: s.partnerName.trim() || partnerFallback, profile: pronouns ? { pronouns: "custom", pronounsCustom: pronouns } : {}, done: true },
    shared: c.shared,
    proposals: {},
    versions: c.versions,
  };
}

/** F-84: new version when the names or shared values on the lock changed. */
function versioned(c: SoloConfig, s: SoloSettings, now: number, partnerFallback: string): SoloConfig {
  const names = [lockName(s.myName ?? "", c.profile), s.partnerName.trim() || partnerFallback];
  const last = c.versions[0];
  if (last && JSON.stringify({ n: last.names, s: last.shared }) === JSON.stringify({ n: names, s: c.shared })) return c;
  return { ...c, versions: [{ version: (last?.version ?? 0) + 1, createdAt: now, names, shared: c.shared }, ...c.versions] };
}

export type SoloConfigAction =
  | { kind: "name"; name: string }
  | { kind: "profile"; patch: unknown }
  | { kind: "consent"; step: ConsentStep; granted: boolean }
  | { kind: "propose"; field: SharedField; value: unknown }
  | { kind: "remove"; field: SharedField }
  | { kind: "finish" };

/** Applies an action; throws "consent_required" or "invalid" like the server would answer. */
export function soloConfigReduce(s: SoloSettings, a: SoloConfigAction, now: number, partnerFallback: string): Partial<SoloSettings> {
  const c = s.config ?? emptySoloConfig();
  const version = (next: SoloConfig, settings: SoloSettings = s) => versioned(next, settings, now, partnerFallback);
  switch (a.kind) {
    case "name": {
      const name = a.name.normalize("NFC").replace(/\s+/g, " ").trim();
      if (!name || name.length > 40) throw new Error("invalid_name");
      const settings = { ...s, myName: name };
      return { myName: name, config: c.done ? version(c, settings) : c };
    }
    case "profile": {
      const patch = validateProfilePatch(a.patch);
      if (!patch) throw new Error("invalid");
      for (const [k, v] of Object.entries(patch)) {
        const step = OWN_FIELD_STEP[k as keyof OwnProfile];
        if (v !== null && step && !c.consents[step]) throw new Error("consent_required");
      }
      const next = { ...c, profile: applyProfilePatch(c.profile, patch) };
      return { config: next.done ? version(next) : next };
    }
    case "consent": {
      if (a.granted) return { config: { ...c, consents: { ...c.consents, [a.step]: true } } };
      const shared: Partial<Record<SharedField, unknown>> = { ...c.shared };
      for (const f of SHARED_FIELDS) if (SHARED_FIELD_STEP[f] === a.step) delete shared[f];
      const next = { ...c, consents: { ...c.consents, [a.step]: false }, profile: stripStep(c.profile, a.step), shared: shared as Partial<SharedValues> };
      return { config: next.done ? version(next) : next };
    }
    case "propose": {
      const v = validateShared(a.field, a.value);
      if (!v) throw new Error("invalid");
      const step = SHARED_FIELD_STEP[v.field];
      if (step && !c.consents[step]) throw new Error("consent_required");
      const next = { ...c, shared: { ...c.shared, [v.field]: v.value } };
      return { config: next.done ? version(next) : next };
    }
    case "remove": {
      const shared: Partial<Record<SharedField, unknown>> = { ...c.shared };
      delete shared[a.field];
      const next = { ...c, shared: shared as Partial<SharedValues> };
      return { config: next.done ? version(next) : next };
    }
    case "finish":
      return { config: version({ ...c, done: true }) };
  }
}
