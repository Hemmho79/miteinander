// The privacy policy inside the app (M10). The text comes from docs/datenschutz (one file per
// language), not from the translation files: it is a legal document with its own review (A-08).
// A small renderer for the few Markdown forms it uses; no HTML is ever injected.
import { Fragment, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Card } from "../components/ui";
import de from "../../../docs/datenschutz/DATENSCHUTZERKLAERUNG.de.md?raw";
import en from "../../../docs/datenschutz/PRIVACY_POLICY.en.md?raw";

function inline(text: string): ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*)/).map((part, i) =>
    part.startsWith("**") && part.endsWith("**") ? <strong key={i}>{part.slice(2, -2)}</strong> : <Fragment key={i}>{part}</Fragment>,
  );
}

type Block = { kind: "h2" | "p" | "note"; text: string } | { kind: "ul" | "ol"; items: string[] };

export function parse(md: string): Block[] {
  const out: Block[] = [];
  for (const raw of md.split("\n")) {
    const line = raw.trimEnd();
    if (!line || line.startsWith("# ")) continue; // the page has its own title
    const last = out[out.length - 1];
    const ul = /^- (.*)$/.exec(line);
    const ol = /^\d+\. (.*)$/.exec(line);
    if (line.startsWith("## ")) out.push({ kind: "h2", text: line.slice(3) });
    else if (line.startsWith("> ")) out.push({ kind: "note", text: line.slice(2) });
    else if (ul) last?.kind === "ul" ? last.items.push(ul[1]!) : out.push({ kind: "ul", items: [ul[1]!] });
    else if (ol) last?.kind === "ol" ? last.items.push(ol[1]!) : out.push({ kind: "ol", items: [ol[1]!] });
    else out.push({ kind: "p", text: line });
  }
  return out;
}

export function PrivacyPage() {
  const { t, i18n } = useTranslation();
  const blocks = parse(i18n.language.startsWith("de") ? de : en);
  return (
    <div className="grid grid-single">
      <Card title={t("privacy.title")} icon="📄" chip={t("privacy.draftChip")}>
        <div className="doc" lang={i18n.language.startsWith("de") ? "de" : "en"}>
          {blocks.map((b, i) => {
            switch (b.kind) {
              case "h2":
                return <h2 key={i}>{b.text}</h2>;
              case "note":
                return (
                  <p key={i} className="doc-note">
                    {inline(b.text)}
                  </p>
                );
              case "p":
                return <p key={i}>{inline(b.text)}</p>;
              case "ul":
                return <ul key={i}>{b.items.map((x, j) => <li key={j}>{inline(x)}</li>)}</ul>;
              case "ol":
                return <ol key={i}>{b.items.map((x, j) => <li key={j}>{inline(x)}</li>)}</ol>;
            }
          })}
        </div>
      </Card>
    </div>
  );
}
