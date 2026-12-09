// M18f (A-12, F-61): the review tool for the operator at /pruefen. Not for couples and not linked
// anywhere in the app. Sign-in with the link from `npm run review -- link` (the code is in the
// address after "#", so it never reaches a log). One entry at a time: approve, change, discard.
// Decisions stay on the server until they are downloaded and taken into the catalogue.
import { useCallback, useEffect, useId, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Card, Segmented, Skeleton } from "../components/ui";

type Catalogue = "questions" | "quiz" | "ideas";
type Decision = "approved" | "edited" | "retired";
type Texts = Record<string, unknown>;
interface Entry {
  id: string;
  status: string;
  de: Texts;
  en: Texts;
  ab?: { de: Texts; en: Texts };
  [k: string]: unknown;
}
interface Item {
  catalogue: Catalogue;
  id: string;
  group: string;
  entry: Entry;
  decision: { decision: Decision; edit: Texts | null; note: string | null; decidedAt: number } | null;
  done: boolean;
}
type Counts = Record<Catalogue, { total: number; decided: number; open: number; pending: number }>;

class Unauthorized extends Error {}

async function call<T>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    credentials: "same-origin",
    headers: body === undefined ? {} : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (res.status === 401) throw new Unauthorized();
  if (!res.ok) throw new Error(String(res.status));
  return (await res.json()) as T;
}

/** Open: nothing decided yet and the catalogue does not say approved or retired. */
const isOpen = (i: Item) => !i.decision && i.entry.status !== "approved" && i.entry.status !== "retired";

export function ReviewPage() {
  const { t } = useTranslation();
  const [state, setState] = useState<"loading" | "out" | "in">("loading");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const check = async () => {
      const code = /^#code=([A-Za-z0-9_-]{16,128})$/.exec(location.hash)?.[1];
      // The code leaves the address at once, also if it is used up.
      if (location.hash) history.replaceState(null, "", "/pruefen");
      setError(null);
      try {
        if (code) await call("POST", "/api/review/login", { code });
      } catch {
        setError(t("contentReview.linkInvalid"));
      }
      const s = await call<{ signedIn: boolean }>("GET", "/api/review/session").catch(() => ({ signedIn: false }));
      setState(s.signedIn ? "in" : "out");
    };
    void check();
    // A link opened while the page is already open only changes the part after "#".
    const onHash = () => void check();
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, [t]);

  if (state === "loading") return <Skeleton lines={4} label={t("common.loading")} />;
  if (state === "out")
    return (
      <div className="grid grid-single">
        <Card title={t("contentReview.signInTitle")} icon="🔐">
          {error && (
            <p className="field-error" role="alert">
              {error}
            </p>
          )}
          <p>{t("contentReview.signInBody")}</p>
          <pre className="review-command">{t("contentReview.command")}</pre>
          <p className="muted">{t("contentReview.signInNote")}</p>
        </Card>
      </div>
    );
  return <Reviewer onSignedOut={() => setState("out")} />;
}

function Reviewer(props: { onSignedOut: () => void }) {
  const { t } = useTranslation();
  const [catalogue, setCatalogue] = useState<Catalogue>("questions");
  const [items, setItems] = useState<Item[] | null>(null);
  const [counts, setCounts] = useState<Counts | null>(null);
  const [group, setGroup] = useState("all");
  const [onlyOpen, setOnlyOpen] = useState(true);
  const [index, setIndex] = useState(0);
  const [failed, setFailed] = useState(false);
  const groupId = useId();
  const openId = useId();

  const guard = useCallback(
    async <T,>(p: Promise<T>): Promise<T | undefined> => {
      try {
        setFailed(false);
        return await p;
      } catch (e) {
        if (e instanceof Unauthorized) props.onSignedOut();
        else setFailed(true);
        return undefined;
      }
    },
    [props],
  );

  const refreshCounts = useCallback(() => void guard(call<Counts>("GET", "/api/review/counts")).then((c) => c && setCounts(c)), [guard]);

  useEffect(() => {
    setItems(null);
    setGroup("all");
    setIndex(0);
    void guard(call<Item[]>("GET", `/api/review/items/${catalogue}`)).then((list) => list && setItems(list));
    refreshCounts();
  }, [catalogue, guard, refreshCounts]);

  const groups = useMemo(() => [...new Set((items ?? []).map((i) => i.group))], [items]);
  // The list is fixed while working through it: a decided entry stays where it is, so "back" works.
  const [snapshot, setSnapshot] = useState<string[]>([]);
  useEffect(() => {
    if (!items) return;
    setSnapshot(items.filter((i) => (group === "all" || i.group === group) && (!onlyOpen || isOpen(i))).map((i) => i.id));
    setIndex(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the filter or the catalogue changes
  }, [group, onlyOpen, items === null, catalogue]);
  const byId = useMemo(() => new Map((items ?? []).map((i) => [i.id, i])), [items]);
  const current = snapshot[index] !== undefined ? byId.get(snapshot[index]!) : undefined;

  const decide = async (decision: Decision, edit: Texts | null, note: string) => {
    if (!current) return;
    const r = await guard(
      call<{ item: Item }>("PUT", "/api/review/decision", { catalogue, id: current.id, decision, edit: edit ?? undefined, note: note || undefined }),
    );
    if (!r) return;
    setItems((list) => list?.map((i) => (i.id === r.item.id ? r.item : i)) ?? null);
    refreshCounts();
    setIndex((n) => Math.min(n + 1, snapshot.length));
  };
  const undo = async () => {
    if (!current) return;
    if ((await guard(call("DELETE", "/api/review/decision", { catalogue, id: current.id }))) === undefined) return;
    setItems((list) => list?.map((i) => (i.id === current.id ? { ...i, decision: null, done: false } : i)) ?? null);
    refreshCounts();
  };
  const signOut = async () => {
    await call("POST", "/api/review/logout").catch(() => undefined);
    props.onSignedOut();
  };

  const groupLabel = (g: string) => {
    const [kind, name] = g.split(":");
    if (kind === "base") return t("contentReview.group.base");
    if (kind === "pack") return t(`packs.name.${name}`, { defaultValue: name });
    if (kind === "season") return t(`seasons.name.${name}`, { defaultValue: name });
    if (kind === "kind") return t(`contentReview.kind.${name}`, { defaultValue: name });
    return t(`prefs.area.${name}`, { defaultValue: name });
  };
  const c = counts?.[catalogue];
  const pending = counts ? Object.values(counts).reduce((n, x) => n + x.pending, 0) : 0;

  return (
    <div className="grid grid-single review">
      <Card title={t("contentReview.title")} icon="🔎">
        <p>{t("contentReview.intro")}</p>
        <Segmented
          label={t("contentReview.catalogueLabel")}
          value={catalogue}
          onChange={setCatalogue}
          options={(["questions", "quiz", "ideas"] as const).map((v) => ({ value: v, label: t(`contentReview.catalogue.${v}`) }))}
        />
        <div className="review-filters">
          <div className="field">
            <label className="field-label" htmlFor={groupId}>
              {t("contentReview.groupLabel")}
            </label>
            <select id={groupId} className="input" value={group} onChange={(e) => setGroup(e.target.value)}>
              <option value="all">{t("contentReview.group.all")}</option>
              {groups.map((g) => (
                <option key={g} value={g}>
                  {groupLabel(g)}
                </option>
              ))}
            </select>
          </div>
          <label className="check" htmlFor={openId}>
            <input id={openId} type="checkbox" checked={onlyOpen} onChange={(e) => setOnlyOpen(e.target.checked)} />
            <span>{t("contentReview.onlyOpen")}</span>
          </label>
        </div>
        {c && (
          <p className="muted" role="status">
            {t("contentReview.progress", { decided: c.decided, total: c.total, open: c.open })}
          </p>
        )}
      </Card>

      {failed && (
        <p className="field-error" role="alert">
          {t("contentReview.failed")}
        </p>
      )}

      {!items ? (
        <Skeleton lines={6} label={t("common.loading")} />
      ) : current ? (
        <ItemCard
          key={`${catalogue}:${current.id}`}
          item={current}
          position={t("contentReview.position", { n: index + 1, total: snapshot.length })}
          groupLabel={groupLabel(current.group)}
          onDecide={decide}
          onUndo={undo}
          onBack={index > 0 ? () => setIndex(index - 1) : undefined}
          onSkip={() => setIndex(index + 1)}
        />
      ) : (
        <Card title={t("contentReview.emptyTitle")} icon="✅">
          <p>{t(snapshot.length ? "contentReview.endBody" : "contentReview.emptyBody")}</p>
          {snapshot.length > 0 && (
            <div className="actions">
              <button type="button" className="button-secondary" onClick={() => setIndex(0)}>
                {t("contentReview.restart")}
              </button>
            </div>
          )}
        </Card>
      )}

      <Card title={t("contentReview.exportTitle")} icon="📦">
        <p>{pending ? t("contentReview.exportBody", { count: pending }) : t("contentReview.exportNone")}</p>
        <div className="actions">
          {pending > 0 && (
            <a className="button-secondary" href="/api/review/export" download>
              {t("contentReview.export")}
            </a>
          )}
          <button type="button" className="button-text" onClick={() => void signOut()}>
            {t("contentReview.signOut")}
          </button>
        </div>
      </Card>
    </div>
  );
}

/** The text parts of an entry with a label each; lists become numbered lines. */
function textRows(texts: Texts, prefix: string[] = []): { path: string[]; value: string }[] {
  return Object.entries(texts).flatMap(([k, v]) =>
    typeof v === "string" ? [{ path: [...prefix, k], value: v }] : Array.isArray(v) ? v.map((x, i) => ({ path: [...prefix, k, String(i)], value: String(x) })) : [],
  );
}

function setPath(edit: Texts, path: string[], value: string, entry: Entry): Texts {
  // Lists are written whole, so the edit keeps their length (the server checks the shape).
  const [lang, key, idx] = path as [string, string, string | undefined];
  const out: Texts = structuredClone(edit);
  if (path[0] === "ab") {
    const ab = ((out["ab"] ??= {}) as Texts);
    const l = ((ab[path[1]!] ??= {}) as Texts);
    l[path[2]!] = value;
    return out;
  }
  const l = ((out[lang] ??= {}) as Texts);
  if (idx === undefined) l[key] = value;
  else {
    const list = (Array.isArray(l[key]) ? [...(l[key] as string[])] : [...((entry[lang] as Texts)[key] as string[])]) as string[];
    list[Number(idx)] = value;
    l[key] = list;
  }
  return out;
}

function getPath(entry: Entry, edit: Texts | null, path: string[]): string {
  const read = (o: unknown): unknown => path.reduce<unknown>((x, k) => (x && typeof x === "object" ? (x as Texts)[k] : undefined), o);
  const e = edit ? read(edit) : undefined;
  return typeof e === "string" ? e : String(read(entry) ?? "");
}

function ItemCard(props: {
  item: Item;
  position: string;
  groupLabel: string;
  onDecide: (d: Decision, edit: Texts | null, note: string) => Promise<void>;
  onUndo: () => Promise<void>;
  onBack?: () => void;
  onSkip: () => void;
}) {
  const { t } = useTranslation();
  const { item } = props;
  const e = item.entry;
  const [editing, setEditing] = useState(false);
  const [edit, setEdit] = useState<Texts | null>(item.decision?.edit ?? null);
  const [note, setNote] = useState(item.decision?.note ?? "");
  const [busy, setBusy] = useState(false);
  const noteId = useId();
  const base = useId();

  const langs = ["de", "en"] as const;
  const rows = (lang: "de" | "en") => [
    ...textRows(e[lang], [lang]),
    ...(e.ab ? textRows(e.ab[lang], ["ab", lang]).map((r) => ({ ...r, ab: true })) : []),
  ];
  const label = (path: string[]) => {
    const ab = path[0] === "ab";
    const key = ab ? path[2]! : path[1]!;
    const idx = ab ? undefined : path[2];
    const name = ab ? t("contentReview.field.ab") : t(`contentReview.field.${key}`, { defaultValue: key });
    return idx === undefined ? name : `${name} ${Number(idx) + 1}${e["answer"] === Number(idx) ? ` · ${t("contentReview.rightAnswer")}` : ""}`;
  };
  const go = async (d: Decision) => {
    setBusy(true);
    await props.onDecide(d, d === "edited" ? edit : null, note);
    setBusy(false);
  };
  const facts = [
    e["type"] && t(`contentReview.type.${String(e["type"])}`, { defaultValue: String(e["type"]) }),
    typeof e["day"] === "number" && t("contentReview.day", { day: e["day"] }),
  ].filter(Boolean) as string[];

  return (
    <Card title={props.position} icon="📝" chip={props.groupLabel}>
      <p className="review-meta">
        <span className="review-id">{e.id}</span>
        {facts.map((f) => (
          <span key={f}> · {f}</span>
        ))}
        <span> · {t("contentReview.inCatalogue", { status: t(`contentReview.status.${e.status}`, { defaultValue: e.status }) })}</span>
      </p>
      {item.decision && (
        <p className="review-decided" role="status">
          {t(`contentReview.decided.${item.decision.decision}`)}
          {item.done ? ` · ${t("contentReview.done")}` : ""}{" "}
          <button type="button" className="button-text" onClick={() => void props.onUndo()}>
            {t("contentReview.undo")}
          </button>
        </p>
      )}
      <div className="review-langs">
        {langs.map((lang) => (
          <section key={lang} className="review-lang" lang={lang} aria-label={t(`contentReview.lang.${lang}`)}>
            <h3 className="review-lang-title">{t(`contentReview.lang.${lang}`)}</h3>
            {rows(lang).map((r) => {
              const id = `${base}-${r.path.join("-")}`;
              const value = getPath(e, edit, r.path);
              // Decided by the original, so the field does not switch while typing.
              const original = getPath(e, null, r.path);
              const long = original.length > 60 || r.path[1] === "text" || r.path[0] === "ab";
              const change = (v: string) => setEdit(setPath(edit ?? {}, r.path, v, e));
              return editing ? (
                <div className="field review-field" key={id}>
                  <label className="field-label" htmlFor={id}>
                    {label(r.path)}
                  </label>
                  {/* Short parts (answers, labels, titles) in one line, sentences in a box. */}
                  {long ? (
                    <textarea id={id} className="textarea" rows={original.length > 140 ? 4 : 2} value={value} onChange={(ev) => change(ev.target.value)} />
                  ) : (
                    <input id={id} className="input" value={value} onChange={(ev) => change(ev.target.value)} />
                  )}
                </div>
              ) : (
                <div className="review-row" key={id}>
                  <span className="review-row-label">{label(r.path)}</span>
                  <span className={r.path[1] === "text" || r.path[1] === "title" ? "review-row-text is-main" : "review-row-text"}>{value}</span>
                </div>
              );
            })}
          </section>
        ))}
      </div>
      {typeof e["source"] === "string" && (
        <p className="review-source">
          {t("contentReview.source")}:{" "}
          <a href={e["source"]} target="_blank" rel="noreferrer noopener">
            {e["source"]}
          </a>
        </p>
      )}
      <div className="field">
        <label className="field-label" htmlFor={noteId}>
          {t("contentReview.note")}
        </label>
        <textarea id={noteId} className="textarea" rows={2} maxLength={1000} value={note} onChange={(ev) => setNote(ev.target.value)} />
      </div>
      <div className="actions">
        {editing ? (
          <>
            <button type="button" className="button-primary" disabled={busy || !edit} onClick={() => void go("edited")}>
              {t("contentReview.saveEdit")}
            </button>
            <button
              type="button"
              className="button-secondary"
              onClick={() => {
                setEditing(false);
                setEdit(item.decision?.edit ?? null);
              }}
            >
              {t("contentReview.cancelEdit")}
            </button>
          </>
        ) : (
          <>
            <button type="button" className="button-primary" disabled={busy} onClick={() => void go("approved")}>
              {t("contentReview.approve")}
            </button>
            <button type="button" className="button-secondary" onClick={() => setEditing(true)}>
              {t("contentReview.edit")}
            </button>
            <button type="button" className="button-danger" disabled={busy} onClick={() => void go("retired")}>
              {t("contentReview.retire")}
            </button>
          </>
        )}
      </div>
      <div className="actions review-nav">
        {props.onBack && (
          <button type="button" className="button-text" onClick={props.onBack}>
            {t("contentReview.back")}
          </button>
        )}
        <button type="button" className="button-text" onClick={props.onSkip}>
          {t("contentReview.skip")}
        </button>
      </div>
    </Card>
  );
}
