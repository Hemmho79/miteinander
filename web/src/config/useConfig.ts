// One interface for the configuration UI, backed by the server (couple) or the device (solo).
import { useCallback, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { partnerLabel, selfLabel, type ConfigView, type ConsentStep, type OwnProfile, type SharedField, type SharedValues } from "../../../server/src/shared/config";
import { api } from "../couple/api";
import { useCouple } from "../couple/CoupleContext";
import { useSolo } from "../solo/SoloContext";
import { soloConfigReduce, soloView, type SoloConfigAction } from "./solo";

export interface ConfigBackend {
  mode: "couple" | "solo";
  view: ConfigView | null;
  setName: (name: string) => Promise<void>;
  setProfile: (patch: Partial<Record<keyof OwnProfile, unknown>>) => Promise<void>;
  setConsent: (step: ConsentStep, granted: boolean) => Promise<void>;
  propose: <F extends SharedField>(field: F, value: SharedValues[F]) => Promise<void>;
  accept: (field: SharedField) => Promise<void>;
  reject: (field: SharedField) => Promise<void>;
  remove: (field: SharedField) => Promise<void>;
  finish: () => Promise<void>;
}

export function useConfig(): ConfigBackend {
  const { t } = useTranslation();
  const couple = useCouple();
  const solo = useSolo();
  const partnerFallback = t("solo.partnerDefault");
  const selfFallback = t("config.youFallback");

  const soloDo = useCallback(
    async (a: SoloConfigAction) => {
      await solo.updateSettings(soloConfigReduce(solo.latestSettings(), a, Date.now(), partnerFallback));
    },
    [solo, partnerFallback],
  );

  const coupleBackend = useMemo<ConfigBackend>(
    () => ({
      mode: "couple",
      view: couple.config,
      setName: (name) => couple.applyConfig(api.setName(name)),
      setProfile: (patch) => couple.applyConfig(api.setProfile(patch)),
      setConsent: (step, granted) => couple.applyConfig(api.setConsent(step, granted)),
      propose: (field, value) => couple.applyConfig(api.propose(field, value)),
      accept: (field) => couple.applyConfig(api.accept(field)),
      reject: (field) => couple.applyConfig(api.reject(field)),
      remove: (field) => couple.applyConfig(api.removeShared(field)),
      finish: () => couple.applyConfig(api.finish()),
    }),
    [couple],
  );

  const soloBackend = useMemo<ConfigBackend>(
    () => ({
      mode: "solo",
      view: soloView(solo.settings, selfFallback, partnerFallback),
      setName: (name) => soloDo({ kind: "name", name }),
      setProfile: (patch) => soloDo({ kind: "profile", patch }),
      setConsent: (step, granted) => soloDo({ kind: "consent", step, granted }),
      propose: (field, value) => soloDo({ kind: "propose", field, value }),
      accept: async () => undefined, // the test partner never proposes
      reject: async () => undefined,
      remove: (field) => soloDo({ kind: "remove", field }),
      finish: () => soloDo({ kind: "finish" }),
    }),
    [solo.settings, soloDo, selfFallback, partnerFallback],
  );

  return couple.active ? coupleBackend : soloBackend;
}

/** Names as the app uses them on this device (F-81: pet name, nickname, name). */
export function useNames(): { self: string; partner: string } {
  const { view } = useConfig();
  if (!view) return { self: "", partner: "" };
  return {
    self: selfLabel(view.me.name, view.me.profile, view.partner?.profile ?? null),
    partner: view.partner ? partnerLabel(view.partner.name, view.partner.profile, view.me.profile) : "",
  };
}
