// Household estimate (M26, F-103): each person estimates alone who takes on which task, visible
// ones like cleaning and invisible ones like keeping appointments in mind, and how it feels.
// The other person's estimate is in no answer of the server before both are done (A-02); then it
// comes in the asking person's words (their "me" is my "you"). No points, no tally, no done-log.
// One open round per couple. A revealed round stays only if both want to keep it; otherwise the
// next round deletes it. Own task texts and estimates are encrypted and never logged; unpairing
// deletes everything (F-42).
import { randomBytes } from "node:crypto";
import type { Database as DB } from "better-sqlite3";
import type { Auth } from "./couples.js";
import { decrypt, encrypt } from "./crypto.js";
import type { EventHub } from "./events.js";
import { HOUSE_FEEL, HOUSE_TASKS, HOUSE_WHO, OWN_TASK_MAX, OWN_TASKS_MAX, mirror, type HouseAssessment } from "./shared/house.js";

export interface HouseTaskView {
  id: string;
  /** A catalogue task, or null for an own one. */
  key: string | null;
  text: string | null;
  byMe: boolean;
}

export interface HouseRoundView {
  id: string;
  startedAt: number;
  tasks: HouseTaskView[];
  mine: HouseAssessment[] | null;
  partnerDone: boolean;
  /** In my words; only once both are done (A-02). */
  partner: HouseAssessment[] | null;
  keepMine: boolean;
  keepPartner: boolean;
}

export interface HouseView {
  round: HouseRoundView | null;
  /** Earlier rounds both wanted to keep, newest first. */
  kept: HouseRoundView[];
}

type Fail = { error: "invalid" | "not_paired" | "not_found" | "locked" | "exists" | "too_many" };

const id = () => randomBytes(12).toString("base64url");

export class HouseService {
  constructor(
    private db: DB,
    private dataKey: Buffer,
    private hub: EventHub,
    private now: () => number = Date.now,
  ) {}

  private partnerOf(auth: Auth): string | null {
    const r = this.db.prepare("SELECT id FROM member WHERE grp_id = ? AND id != ?").get(auth.groupId, auth.memberId) as { id: string } | undefined;
    return r?.id ?? null;
  }

  private open(groupId: string): { id: string; started_at: number } | undefined {
    return this.db.prepare("SELECT id, started_at FROM house_round WHERE grp_id = ? AND kept = 0").get(groupId) as { id: string; started_at: number } | undefined;
  }

  private answer(roundId: string, memberId: string): { value: HouseAssessment[]; keep: boolean } | null {
    const r = this.db.prepare("SELECT value_enc, keep FROM house_answer WHERE round_id = ? AND member_id = ?").get(roundId, memberId) as
      | { value_enc: Buffer; keep: number }
      | undefined;
    return r ? { value: JSON.parse(decrypt(this.dataKey, r.value_enc, `house|${roundId}|${memberId}`)) as HouseAssessment[], keep: r.keep === 1 } : null;
  }

  private tasks(auth: Auth, roundId: string): HouseTaskView[] {
    const rows = this.db.prepare("SELECT id, key, text_enc, added_by FROM house_task WHERE round_id = ? ORDER BY pos").all(roundId) as {
      id: string;
      key: string | null;
      text_enc: Buffer | null;
      added_by: string | null;
    }[];
    return rows.map((r) => ({
      id: r.id,
      key: r.key,
      text: r.text_enc ? decrypt(this.dataKey, r.text_enc, `house-t|${roundId}|${r.id}`) : null,
      byMe: r.added_by === auth.memberId,
    }));
  }

  private round(auth: Auth, r: { id: string; started_at: number }, partner: string | null): HouseRoundView {
    const mine = this.answer(r.id, auth.memberId);
    const theirs = partner ? this.answer(r.id, partner) : null;
    const both = Boolean(mine && theirs);
    return {
      id: r.id,
      startedAt: r.started_at,
      tasks: this.tasks(auth, r.id),
      mine: mine?.value ?? null,
      partnerDone: theirs !== null,
      partner: both ? theirs!.value.map((a) => ({ who: mirror(a.who), feel: a.feel })) : null,
      keepMine: mine?.keep ?? false,
      keepPartner: both ? theirs!.keep : false,
    };
  }

  view(auth: Auth): HouseView {
    const partner = this.partnerOf(auth);
    const open = this.open(auth.groupId);
    const kept = this.db.prepare("SELECT id, started_at FROM house_round WHERE grp_id = ? AND kept = 1 ORDER BY started_at DESC").all(auth.groupId) as {
      id: string;
      started_at: number;
    }[];
    return { round: open ? this.round(auth, open, partner) : null, kept: kept.map((r) => this.round(auth, r, partner)) };
  }

  private done(roundId: string): number {
    return (this.db.prepare("SELECT COUNT(*) AS n FROM house_answer WHERE round_id = ?").get(roundId) as { n: number }).n;
  }

  /** A new round. An open one that both finished makes way: kept if both want it, else deleted. */
  start(auth: Auth): HouseView | Fail {
    if (!this.partnerOf(auth)) return { error: "not_paired" };
    const open = this.open(auth.groupId);
    if (open) {
      if (this.done(open.id) < 2) return { error: "exists" };
      const keep = (this.db.prepare("SELECT COUNT(*) AS n FROM house_answer WHERE round_id = ? AND keep = 1").get(open.id) as { n: number }).n === 2;
      if (keep) this.db.prepare("UPDATE house_round SET kept = 1 WHERE id = ?").run(open.id);
      else this.db.prepare("DELETE FROM house_round WHERE id = ?").run(open.id);
    }
    const rid = id();
    this.db.transaction(() => {
      this.db.prepare("INSERT INTO house_round (id, grp_id, started_at) VALUES (?, ?, ?)").run(rid, auth.groupId, this.now());
      const add = this.db.prepare("INSERT INTO house_task (id, round_id, key, pos) VALUES (?, ?, ?, ?)");
      HOUSE_TASKS.forEach((k, i) => add.run(id(), rid, k, i));
    })();
    this.hub.publish(auth.groupId, "house");
    return this.view(auth);
  }

  /** Own tasks: only while nobody has sent an estimate, so both estimate the same list. */
  addTask(auth: Auth, text: unknown): HouseView | Fail {
    if (typeof text !== "string") return { error: "invalid" };
    const t = text.normalize("NFC").replace(/\s+/g, " ").trim();
    if (t.length < 1 || t.length > OWN_TASK_MAX) return { error: "invalid" };
    const open = this.open(auth.groupId);
    if (!open) return { error: "not_found" };
    if (this.done(open.id) > 0) return { error: "locked" };
    const own = (this.db.prepare("SELECT COUNT(*) AS n FROM house_task WHERE round_id = ? AND key IS NULL").get(open.id) as { n: number }).n;
    if (own >= OWN_TASKS_MAX) return { error: "too_many" };
    const pos = (this.db.prepare("SELECT MAX(pos) AS p FROM house_task WHERE round_id = ?").get(open.id) as { p: number }).p + 1;
    const tid = id();
    this.db
      .prepare("INSERT INTO house_task (id, round_id, text_enc, added_by, pos) VALUES (?, ?, ?, ?, ?)")
      .run(tid, open.id, encrypt(this.dataKey, t, `house-t|${open.id}|${tid}`), auth.memberId, pos);
    this.hub.publish(auth.groupId, "house");
    return this.view(auth);
  }

  removeTask(auth: Auth, taskId: unknown): HouseView | Fail {
    if (typeof taskId !== "string") return { error: "invalid" };
    const open = this.open(auth.groupId);
    if (!open) return { error: "not_found" };
    if (this.done(open.id) > 0) return { error: "locked" };
    // Either person can take an own task away again; catalogue tasks stay (they can say "does not apply").
    const r = this.db.prepare("DELETE FROM house_task WHERE id = ? AND round_id = ? AND key IS NULL").run(taskId, open.id);
    if (!r.changes) return { error: "not_found" };
    this.hub.publish(auth.groupId, "house");
    return this.view(auth);
  }

  /** The whole estimate at once; final once sent. */
  estimate(auth: Auth, value: unknown): HouseView | Fail {
    const open = this.open(auth.groupId);
    if (!open) return { error: "not_found" };
    const n = (this.db.prepare("SELECT COUNT(*) AS n FROM house_task WHERE round_id = ?").get(open.id) as { n: number }).n;
    if (!Array.isArray(value) || value.length !== n) return { error: "invalid" };
    const clean: HouseAssessment[] = [];
    for (const v of value as unknown[]) {
      if (!v || typeof v !== "object") return { error: "invalid" };
      const o = v as Record<string, unknown>;
      if (Object.keys(o).some((k) => k !== "who" && k !== "feel")) return { error: "invalid" };
      if (!(HOUSE_WHO as readonly unknown[]).includes(o["who"])) return { error: "invalid" };
      const feel = o["feel"] ?? null;
      if (feel !== null && !(HOUSE_FEEL as readonly unknown[]).includes(feel)) return { error: "invalid" };
      clean.push({ who: o["who"] as HouseAssessment["who"], feel: feel as HouseAssessment["feel"] });
    }
    if (this.answer(open.id, auth.memberId)) return { error: "locked" };
    this.db
      .prepare("INSERT INTO house_answer (round_id, member_id, value_enc, done_at) VALUES (?, ?, ?, ?)")
      .run(open.id, auth.memberId, encrypt(this.dataKey, JSON.stringify(clean), `house|${open.id}|${auth.memberId}`), this.now());
    this.hub.publish(auth.groupId, "house");
    return this.view(auth);
  }

  /** After the reveal: whether I want to keep this round once the next one starts. */
  keep(auth: Auth, keep: unknown): HouseView | Fail {
    if (typeof keep !== "boolean") return { error: "invalid" };
    const open = this.open(auth.groupId);
    if (!open || this.done(open.id) < 2) return { error: "not_found" };
    this.db.prepare("UPDATE house_answer SET keep = ? WHERE round_id = ? AND member_id = ?").run(keep ? 1 : 0, open.id, auth.memberId);
    this.hub.publish(auth.groupId, "house");
    return this.view(auth);
  }

  /** Either person ends the open round, or deletes a kept one; nothing stays. */
  remove(auth: Auth, roundId: unknown): HouseView | Fail {
    if (typeof roundId !== "string") return { error: "invalid" };
    const r = this.db.prepare("DELETE FROM house_round WHERE id = ? AND grp_id = ?").run(roundId, auth.groupId);
    if (!r.changes) return { error: "not_found" };
    this.hub.publish(auth.groupId, "house");
    return this.view(auth);
  }

  /** Data export (F-44): the task lists and only the own estimates. */
  exportMine(auth: Auth): { startedAt: string; tasks: string[]; mine: HouseAssessment[] | null }[] {
    const v = this.view(auth);
    return [...(v.round ? [v.round] : []), ...v.kept].map((r) => ({
      startedAt: new Date(r.startedAt).toISOString(),
      tasks: r.tasks.map((t) => t.key ?? t.text ?? ""),
      mine: r.mine,
    }));
  }
}
