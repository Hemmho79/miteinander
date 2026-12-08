import { useTranslation } from "react-i18next";
import { navigate, TABS, type TabId } from "../router";

export function TabBar(props: { active: TabId | null }) {
  const { t } = useTranslation();
  return (
    <nav className="tabbar" aria-label={t("app.mainNav")}>
      <ul className="tabbar-list">
        {TABS.map((tab) => {
          const current = tab.id === props.active;
          return (
            <li key={tab.id} className={tab.id === "question" ? "tab tab-main" : "tab"}>
              <a
                href={tab.path}
                className="tab-link"
                aria-current={current ? "page" : undefined}
                onClick={(e) => {
                  e.preventDefault();
                  navigate(tab.path);
                }}
              >
                <span className="tab-icon" aria-hidden="true">
                  {tab.icon}
                </span>
                <span className="tab-label">{t(`tabs.${tab.id}`)}</span>
              </a>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
