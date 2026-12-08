// M12: the editorial rules (check:content) and the review round trip (content:review / import).
import path from "node:path";
import { describe, expect, it } from "vitest";
import { checkCatalogue } from "../../server/src/shared/catalogue.js";
import type { Question } from "../../server/src/shared/logic.js";
import { formatCatalogue, readCatalogue } from "./io.js";
import { applyReview, betaSelection, parseCsv, toCsv } from "./review.js";
import { approvedShortfall } from "../../server/src/shared/catalogue.js";

const base = (id: string, extra: Partial<Question> = {}): Question =>
  ({
    id,
    type: "text",
    tags: ["everyday"],
    status: "draft",
    de: { text: `Was hat dich heute gefreut, Nummer ${id}?`, impulse: "Erzählt es euch." },
    en: { text: `What made you happy today, number ${id}?`, impulse: "Tell each other." },
    ...extra,
  }) as Question;

describe("catalogue check", () => {
  it("the catalogue in the repository passes", () => {
    const r = checkCatalogue(readCatalogue(path.resolve(__dirname, "../../content/questions.json")).questions);
    expect(r.errors).toEqual([]);
  });

  it("finds gendered words, duplicates, bad ids, tags, lengths and incomplete translations", () => {
    const r = checkCatalogue([
      base("q0001"),
      base("q0001"),
      base("q0002", { de: { text: "Was schätzt du an deinem Partner?", impulse: "Sagt es euch." } } as Partial<Question>),
      base("q0003", { en: { text: "What does she like most about you?", impulse: "Tell each other." } } as Partial<Question>),
      base("x1"),
      base("dist0001"),
      base("q0004", { tags: ["moon"] } as Partial<Question>),
      base("q0005", { de: { text: "Kurz?", impulse: "Erzählt es euch." } } as Partial<Question>),
      base("q0006", { en: undefined } as unknown as Partial<Question>),
      base("q0007", { type: "choice", de: { text: "Was passt heute am besten?", impulse: "Macht es so.", options: ["A", "B"] }, en: { text: "What fits best today?", impulse: "Do it.", options: ["A"] } } as Partial<Question>),
      base("q0008", { type: "scale" } as Partial<Question>),
      base("long0001", { pack: "longterm", ab: { de: { text: "Was hat dich heute gefreut, Nummer long0001?" }, en: { text: "Something else entirely here?" } } } as Partial<Question>),
    ]);
    const has = (s: string) => expect(r.errors.some((e) => e.includes(s)), s).toBe(true);
    has("q0001: duplicate id");
    has('q0002: de: not gender-neutral ("Partner")');
    has('q0003: en: not gender-neutral ("she")');
    has("x1: id must be q and four digits");
    has("dist0001: id must be q and four digits");
    has('q0004: unknown tag "moon"');
    has("q0005: de: text has 5 characters");
    has("q0006: en: text and impulse are required");
    has("q0007: de and en need the same number of options");
    has("q0008: scale must be 1 to 5");
    has("long0001: ab.de: same as the first wording");
    expect(r.counts["pool"]).toMatchObject({ base: 11, longterm: 1 });
  });
});

describe("review round trip (F-61)", () => {
  it("exports every question with both languages and takes back only valid statuses", () => {
    const qs = [base("q0001"), base("q0002", { type: "choice", de: { text: "Was passt heute?", impulse: "Sagt es; dann los.", options: ["Ja", 'Nein "doch"'] }, en: { text: "What fits?", impulse: "Say it.", options: ["Yes", "No"] } } as Partial<Question>), base("q0003")];
    const csv = toCsv(qs);
    expect(csv.startsWith("﻿id;pool;status")).toBe(true);
    const rows = parseCsv(csv);
    expect(rows).toHaveLength(4);
    expect(rows[2]![6]).toBe("Sagt es; dann los.");
    expect(rows[2]![7]).toBe('Ja | Nein "doch"');
    // The reviewer fills in the statuses.
    rows[1]![13] = "approved";
    rows[2]![13] = "Retired";
    rows[2]![14] = "Antwortmöglichkeiten unklar";
    const back = rows.map((r) => r.map((c) => (/[;"]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(";")).join("\n");
    const r = applyReview(qs, parseCsv(back));
    expect(r).toEqual({ changed: 2, notes: ["q0002: Antwortmöglichkeiten unklar"], errors: [] });
    expect(qs.map((q) => q.status)).toEqual(["approved", "retired", "draft"]);
    expect(applyReview(qs, parseCsv("id;new_status\nq0003;great\nq9999;approved")).errors).toEqual(['q0003: unknown status "great"', 'unknown id "q9999"']);
  });

  it("keeps one question per line in the catalogue file", () => {
    const text = formatCatalogue({ _comment: "c", questions: [base("q0001"), base("q0002")] });
    expect(text.split("\n")).toHaveLength(8); // 2 questions on 2 lines, frame, final newline
    expect(JSON.parse(text).questions).toHaveLength(2);
  });
});

describe("beta review package and start guard (M14)", () => {
  const cat = readCatalogue();
  it("picks 120 base questions over all tags and types, deterministically", () => {
    const pick = betaSelection(cat.questions);
    expect(pick).toHaveLength(120);
    expect(new Set(pick.map((q) => q.id)).size).toBe(120);
    expect(pick.every((q) => !q.pack && q.status !== "retired")).toBe(true);
    const tags = new Set(cat.questions.filter((q) => !q.pack).map((q) => q.tags[0]));
    expect(new Set(pick.map((q) => q.tags[0]))).toEqual(tags);
    expect(new Set(pick.map((q) => q.type))).toEqual(new Set(["text", "choice", "scale"]));
    expect(betaSelection(cat.questions).map((q) => q.id)).toEqual(pick.map((q) => q.id));
  });
  it("production needs 90 approved base questions; pack questions do not count", () => {
    const qs = cat.questions.map((q) => ({ ...q }));
    expect(approvedShortfall(qs)).toBe(90);
    for (const q of qs.filter((x) => x.pack).slice(0, 100)) q.status = "approved";
    expect(approvedShortfall(qs)).toBe(90);
    for (const q of betaSelection(qs).slice(0, 89)) q.status = "approved";
    expect(approvedShortfall(qs)).toBe(1);
    betaSelection(qs).find((q) => q.status !== "approved")!.status = "approved";
    expect(approvedShortfall(qs)).toBe(0);
  });
});
