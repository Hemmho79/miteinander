// Topic packs (M12, F-20): extra questions for distance, queer couples, patchwork families and
// long relationships. A shared value like the others (F-82): one person proposes, it applies only
// once the other agrees, either can remove it. Needs the consent of the relationship step (N-01),
// because the choice can say something about the relationship form. Plus, usable in the trial
// (Entscheidung M12-C). Excluded topics keep applying inside the packs.
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Card, LinkButton } from "../components/ui";
import { useCouple } from "../couple/CoupleContext";
import { PACKS, type Pack } from "../../../server/src/shared/logic";
import { suggestPacks } from "../../../server/src/shared/config";
import { ConsentBox, useBusy } from "./fields";
import { ConsentCtx, proposeIfChanged, Shared } from "./Steps";
import { useConfig } from "./useConfig";

function localDate(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function PacksCard() {
  const { t } = useTranslation();
  const cfg = useConfig();
  const { plus } = useCouple();
  const view = cfg.view;
  const cur = (view?.proposals.packs?.byMe ? view.proposals.packs.value : view?.shared.packs) as { list?: Pack[] } | undefined;
  const [list, setList] = useState<Pack[]>(cur?.list ?? []);
  const [checked, setChecked] = useState(false);
  const [saved, setSaved] = useState(false);
  const { busy, error, run } = useBusy();
  if (!view || cfg.mode !== "couple" || !view.partner) return null;

  const granted = view.me.consents.relationship;
  const enabled = granted || checked;
  const allowed = plus?.plus ?? false;
  const suggested = suggestPacks(view.shared, localDate());
  const ensureConsent = async () => {
    if (!granted && checked) await cfg.setConsent("relationship", true);
  };

  return (
    <Card title={t("packs.title")} icon="🧩" chip={t("packs.chip")}>
      <form
        className="answer-form"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          setSaved(false);
          void run(async () => {
            await ensureConsent();
            if (list.length > 0) await proposeIfChanged(cfg, "packs", { list: [...list].sort() });
            else if (view.shared.packs) await cfg.remove("packs");
          }).then((ok) => ok && setSaved(true));
        }}
      >
        <p>{t("packs.intro")}</p>
        {!allowed && (
          <div className="plus-hint">
            <p>{t("packs.plusOnly")}</p>
            <div className="actions">
              <LinkButton href="/plus" label={t("share.toPlus")} secondary />
            </div>
          </div>
        )}
        <ConsentBox purpose={t("packs.purpose")} granted={granted} checked={checked} onChange={setChecked} />
        <ConsentCtx.Provider value={ensureConsent}>
          <fieldset className="step-fields" disabled={!enabled || !allowed || busy}>
            <legend className="field-label">{t("packs.legend")}</legend>
            <div className="option-list">
              {PACKS.map((p) => (
                <label key={p} className="option option-detail">
                  <input
                    type="checkbox"
                    checked={list.includes(p)}
                    onChange={(e) => setList((l) => (e.target.checked ? [...l, p] : l.filter((x) => x !== p)))}
                  />
                  <span>
                    <span className="option-name">
                      {t(`packs.name.${p}`)}
                      {suggested.includes(p) && <span className="shared-badge">{t("packs.suggested")}</span>}
                    </span>
                    <span className="muted option-desc">{t(`packs.desc.${p}`)}</span>
                  </span>
                </label>
              ))}
            </div>
            <p className="muted">{t("packs.topicsNote")}</p>
          </fieldset>
          {/* Declining or removing is always possible, without Plus (like the share card). */}
          <Shared field="packs" />
          {error && (
            <p className="field-error" role="alert">
              {error}
            </p>
          )}
          <div className="actions">
            <button type="submit" className="button-primary" disabled={busy || !enabled || !allowed} aria-busy={busy || undefined}>
              {t("packs.propose")}
            </button>
          </div>
          <p className="muted" role="status">
            {saved ? t("config.saved") : ""}
          </p>
        </ConsentCtx.Provider>
      </form>
    </Card>
  );
}
