// One idea as a public page (M18c, F-94): /idee/<id>. Only the catalogue entry, the same for
// everyone: no place, no plan, no couple, nothing personal. Free to share for anyone.
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Card, LinkButton, Skeleton } from "../components/ui";
import type { Idea } from "../../../server/src/shared/ideas";
import { IdeaLink } from "./IdeaLink";
import { loadCatalogue } from "./useIdeas";

const BUDGET = ["€0", "€", "€€", "€€€"] as const;

export function ideaIdFromPath(path: string): string | null {
  return /^\/idee\/([a-z0-9_-]{1,40})\/?$/.exec(path)?.[1] ?? null;
}

export function IdeaPage(props: { onboarded: boolean }) {
  const { t, i18n } = useTranslation();
  const en = !i18n.language.startsWith("de"); // content exists in de and en; other languages read the English text
  const id = ideaIdFromPath(location.pathname);
  const [idea, setIdea] = useState<Idea | null | undefined>(undefined);

  useEffect(() => {
    let alive = true;
    void loadCatalogue().then(
      (all) => alive && setIdea(all.find((i) => i.id === id) ?? null),
      () => alive && setIdea(null),
    );
    return () => {
      alive = false;
    };
  }, [id]);

  if (idea === undefined) return <Skeleton lines={4} label={t("common.loading")} />;
  return (
    <div className="grid grid-single">
      {idea === null ? (
        <Card title={t("ideaPage.missingTitle")} icon="💡">
          <p>{t("ideaPage.missing")}</p>
        </Card>
      ) : (
        <Card title={idea[en ? "en" : "de"].title} icon="💡" chip={t(`vacation.kind.${idea.area}`)}>
          <p>{idea[en ? "en" : "de"].text}</p>
          <p className="idea-meta small">
            <span>{t(`ideas.budget.${idea.budget}`, { sign: BUDGET[idea.budget] })}</span>
            <span>{t(`ideas.setting.${idea.setting}`)}</span>
          </p>
          {idea.status !== "approved" && <p className="draft-note">{t("ideaPage.draft")}</p>}
          <IdeaLink id={idea.id} title={idea[en ? "en" : "de"].title} primary />
        </Card>
      )}
      <Card title={t("ideaPage.appTitle")} icon="💞">
        <p>{t("ideaPage.appBody")}</p>
        <div className="actions">
          <LinkButton href={props.onboarded ? "/plan" : "/"} label={t(props.onboarded ? "ideaPage.appOpen" : "ideaPage.appTry")} secondary />
        </div>
      </Card>
    </div>
  );
}
