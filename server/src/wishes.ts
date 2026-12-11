// Wish lists (M27, F-104): each person keeps an own list that the other person sees. The other
// person may reserve a wish covertly: the owner's view never says whether a wish is reserved, and
// reserving publishes no event, so not even the timing gives it away. Texts are encrypted and
// never logged; unpairing deletes them (F-42).
import { randomBytes } from "node:crypto";
import type { Database as DB } from "better-sqlite3";
import type { Auth } from "./couples.js";
import { decrypt, encrypt } from "./crypto.js";
import type { EventHub } from "./events.js";

export const WISH_MAX = 200;
export const WISHES_MAX = 50;

export interface OwnWish {
  id: string;
  text: string;
}
export interface PartnerWish {
  id: string;
  text: string;
  /** Reserved by this person (with two people the only one who can). */
  reserved: boolean;
}
export interface WishesView {
  mine: OwnWish[];
  partner: PartnerWish[];
}

type Fail = { error: "invalid" | "not_paired" | "not_found" | "too_many" | "locked" };

export class WishService {
  constructor(
    private db: DB,
    private dataKey: Buffer,
    private hub: EventHub,
    private now: () => number = Date.now,
  ) {}

  private aad(groupId: string, id: string) {
    return `wish|${groupId}|${id}`;
  }

  view(auth: Auth): WishesView {
    const rows = this.db.prepare("SELECT id, owner_id, text_enc, reserved_by FROM wish WHERE grp_id = ? ORDER BY created_at, id").all(auth.groupId) as {
      id: string;
      owner_id: string;
      text_enc: Buffer;
      reserved_by: string | null;
    }[];
    const text = (r: (typeof rows)[number]) => decrypt(this.dataKey, r.text_enc, this.aad(auth.groupId, r.id));
    return {
      // The own list: id and text only, never anything about a reservation.
      mine: rows.filter((r) => r.owner_id === auth.memberId).map((r) => ({ id: r.id, text: text(r) })),
      partner: rows.filter((r) => r.owner_id !== auth.memberId).map((r) => ({ id: r.id, text: text(r), reserved: r.reserved_by === auth.memberId })),
    };
  }

  add(auth: Auth, text: unknown): WishesView | Fail {
    if (typeof text !== "string") return { error: "invalid" };
    const t = text.normalize("NFC").replace(/\s+/g, " ").trim();
    if (t.length < 1 || t.length > WISH_MAX) return { error: "invalid" };
    if (!this.db.prepare("SELECT 1 FROM member WHERE grp_id = ? AND id != ?").get(auth.groupId, auth.memberId)) return { error: "not_paired" };
    const n = (this.db.prepare("SELECT COUNT(*) AS n FROM wish WHERE owner_id = ?").get(auth.memberId) as { n: number }).n;
    if (n >= WISHES_MAX) return { error: "too_many" };
    const id = randomBytes(12).toString("base64url");
    this.db
      .prepare("INSERT INTO wish (id, grp_id, owner_id, text_enc, created_at) VALUES (?, ?, ?, ?, ?)")
      .run(id, auth.groupId, auth.memberId, encrypt(this.dataKey, t, this.aad(auth.groupId, id)), this.now());
    this.hub.publish(auth.groupId, "wishes");
    return this.view(auth);
  }

  /** Only the owner removes a wish (also once it is fulfilled); a reservation goes with it. */
  remove(auth: Auth, id: unknown): WishesView | Fail {
    if (typeof id !== "string") return { error: "invalid" };
    if (!this.db.prepare("DELETE FROM wish WHERE id = ? AND owner_id = ?").run(id, auth.memberId).changes) return { error: "not_found" };
    this.hub.publish(auth.groupId, "wishes");
    return this.view(auth);
  }

  /** Reserve or release a wish of the other person. No event: the owner must not notice. */
  reserve(auth: Auth, id: unknown, reserved: unknown): WishesView | Fail {
    if (typeof id !== "string" || typeof reserved !== "boolean") return { error: "invalid" };
    const r = this.db.prepare("SELECT owner_id FROM wish WHERE id = ? AND grp_id = ?").get(id, auth.groupId) as { owner_id: string } | undefined;
    if (!r) return { error: "not_found" };
    if (r.owner_id === auth.memberId) return { error: "locked" };
    this.db.prepare("UPDATE wish SET reserved_by = ? WHERE id = ?").run(reserved ? auth.memberId : null, id);
    return this.view(auth);
  }

  /** Export (F-44): the own list without reservations, and the other person's wishes this person reserved. */
  exportMine(auth: Auth): { mine: string[]; reservedForPartner: string[] } {
    const v = this.view(auth);
    return { mine: v.mine.map((w) => w.text), reservedForPartner: v.partner.filter((w) => w.reserved).map((w) => w.text) };
  }
}
