// SQLite access. All SQL lives here or in the repositories; migrations run at start.
import Database from "better-sqlite3";
import path from "node:path";

export type DB = Database.Database;

// Append only. Each entry runs once, in order, inside a transaction.
export const MIGRATIONS: string[] = [
  `
  CREATE TABLE grp (
    id TEXT PRIMARY KEY,
    created_at INTEGER NOT NULL,
    tz TEXT NOT NULL,
    seed TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('open', 'paired')),
    pass_hash TEXT NOT NULL UNIQUE,
    invite_expires_at INTEGER NOT NULL
  );
  CREATE TABLE member (
    id TEXT PRIMARY KEY,
    grp_id TEXT NOT NULL REFERENCES grp(id) ON DELETE CASCADE,
    slot INTEGER NOT NULL,
    name_enc BLOB NOT NULL,
    personal_hash TEXT NOT NULL,
    vault BLOB,
    vault_updated_at INTEGER,
    joined_at INTEGER NOT NULL,
    UNIQUE (grp_id, slot)
  );
  CREATE TABLE device (
    id TEXT PRIMARY KEY,
    member_id TEXT NOT NULL REFERENCES member(id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL UNIQUE,
    created_at INTEGER NOT NULL,
    last_seen_at INTEGER NOT NULL
  );
  CREATE TABLE daily (
    grp_id TEXT NOT NULL REFERENCES grp(id) ON DELETE CASCADE,
    date TEXT NOT NULL,
    question_id TEXT NOT NULL,
    revealed_at INTEGER,
    PRIMARY KEY (grp_id, date)
  );
  CREATE TABLE answer (
    grp_id TEXT NOT NULL,
    date TEXT NOT NULL,
    member_id TEXT NOT NULL REFERENCES member(id) ON DELETE CASCADE,
    value_enc BLOB NOT NULL,
    answered_at INTEGER NOT NULL,
    reaction TEXT,
    PRIMARY KEY (grp_id, date, member_id),
    FOREIGN KEY (grp_id, date) REFERENCES daily(grp_id, date) ON DELETE CASCADE
  );
  `,
  // M3b: voice note per person and day (F-11), encrypted with MT_DATA_KEY like answers.
  `
  CREATE TABLE voice (
    grp_id TEXT NOT NULL,
    date TEXT NOT NULL,
    member_id TEXT NOT NULL REFERENCES member(id) ON DELETE CASCADE,
    mime TEXT NOT NULL,
    duration_ms INTEGER NOT NULL,
    data_enc BLOB NOT NULL,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (grp_id, date, member_id),
    FOREIGN KEY (grp_id, date) REFERENCES daily(grp_id, date) ON DELETE CASCADE
  );
  `,
  // M4: couple configuration (F-81 to F-84). Contents encrypted with MT_DATA_KEY; logs hold no content.
  `
  ALTER TABLE member ADD COLUMN profile_enc BLOB;
  ALTER TABLE member ADD COLUMN config_done_at INTEGER;
  CREATE TABLE consent_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    member_id TEXT NOT NULL REFERENCES member(id) ON DELETE CASCADE,
    step TEXT NOT NULL,
    granted INTEGER NOT NULL,
    at INTEGER NOT NULL
  );
  CREATE TABLE shared_value (
    grp_id TEXT NOT NULL REFERENCES grp(id) ON DELETE CASCADE,
    field TEXT NOT NULL,
    value_enc BLOB NOT NULL,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (grp_id, field)
  );
  CREATE TABLE proposal (
    grp_id TEXT NOT NULL REFERENCES grp(id) ON DELETE CASCADE,
    field TEXT NOT NULL,
    value_enc BLOB NOT NULL,
    proposed_by TEXT NOT NULL REFERENCES member(id) ON DELETE CASCADE,
    proposed_at INTEGER NOT NULL,
    PRIMARY KEY (grp_id, field)
  );
  CREATE TABLE proposal_ack (
    grp_id TEXT NOT NULL,
    field TEXT NOT NULL,
    member_id TEXT NOT NULL REFERENCES member(id) ON DELETE CASCADE,
    acked_at INTEGER NOT NULL,
    PRIMARY KEY (grp_id, field, member_id),
    FOREIGN KEY (grp_id, field) REFERENCES proposal(grp_id, field) ON DELETE CASCADE
  );
  CREATE TABLE config_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    grp_id TEXT NOT NULL REFERENCES grp(id) ON DELETE CASCADE,
    member_id TEXT,
    field TEXT NOT NULL,
    action TEXT NOT NULL,
    at INTEGER NOT NULL
  );
  CREATE TABLE config_version (
    grp_id TEXT NOT NULL REFERENCES grp(id) ON DELETE CASCADE,
    version INTEGER NOT NULL,
    snapshot_enc BLOB NOT NULL,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (grp_id, version)
  );
  `,
  // M6: licenses live outside the couple, so unpairing does not delete a paid period (F-53).
  // claim_hash: keyed hash of a random id that only the person's device knows; it recognises
  // the payer (and, for a while, the other person) in a later couple. No names, no content.
  `
  ALTER TABLE member ADD COLUMN claim_hash TEXT;
  CREATE TABLE license (
    id TEXT PRIMARY KEY,
    owner_claim TEXT NOT NULL,
    source TEXT NOT NULL CHECK (source IN ('stripe', 'fake', 'play')),
    plan TEXT NOT NULL CHECK (plan IN ('month', 'year', 'lifetime')),
    status TEXT NOT NULL CHECK (status IN ('incomplete', 'active', 'ended')),
    customer TEXT,
    ref TEXT UNIQUE,
    period_end INTEGER,
    cancel_at_period_end INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX license_owner ON license(owner_claim);
  CREATE TABLE grace (
    claim TEXT PRIMARY KEY,
    until INTEGER NOT NULL
  );
  `,
  // M7: vacation planning (F-88.8). Belongs to the couple: unpairing deletes it (F-42).
  // Per person: settings (shared after the reveal), quota (never shared), wishes (hidden until
  // both are done). Per plan: the proposal and what both confirmed. All encrypted.
  `
  CREATE TABLE vacation_plan (
    id TEXT PRIMARY KEY,
    grp_id TEXT NOT NULL REFERENCES grp(id) ON DELETE CASCADE,
    from_month TEXT NOT NULL,
    to_month TEXT NOT NULL,
    created_by TEXT NOT NULL,
    revealed_at INTEGER,
    proposal_enc BLOB,
    proposal_version INTEGER NOT NULL DEFAULT 0,
    confirmed_enc BLOB,
    confirmed_at INTEGER,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX vacation_plan_grp ON vacation_plan(grp_id);
  CREATE TABLE vacation_member (
    plan_id TEXT NOT NULL REFERENCES vacation_plan(id) ON DELETE CASCADE,
    member_id TEXT NOT NULL REFERENCES member(id) ON DELETE CASCADE,
    settings_enc BLOB,
    quota_enc BLOB,
    wishes_enc BLOB,
    done_at INTEGER,
    ack_version INTEGER,
    PRIMARY KEY (plan_id, member_id)
  );
  `,
  // M8: Google sign-in (F-08). google_hash: keyed hash of Google's account id, nothing else from
  // Google. key_escrow: the person's vault key, encrypted, only with the person's consent.
  // Both live on the member row, so unpairing and deleting the account remove them (F-42).
  `
  ALTER TABLE member ADD COLUMN google_hash TEXT;
  CREATE UNIQUE INDEX member_google ON member(google_hash) WHERE google_hash IS NOT NULL;
  ALTER TABLE member ADD COLUMN key_escrow BLOB;
  `,
  // M9: daily reminder (F-12). Time and zone per person (E-07), "once a day" by reminder_last.
  // push_sub: one Web Push subscription per device, endpoint encrypted; no keys are stored,
  // because pushes carry no payload. Removed with the device, the person and the couple.
  `
  ALTER TABLE member ADD COLUMN reminder_time TEXT;
  ALTER TABLE member ADD COLUMN reminder_tz TEXT;
  ALTER TABLE member ADD COLUMN reminder_quiet INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE member ADD COLUMN reminder_last TEXT;
  CREATE TABLE push_sub (
    device_id TEXT PRIMARY KEY REFERENCES device(id) ON DELETE CASCADE,
    member_id TEXT NOT NULL REFERENCES member(id) ON DELETE CASCADE,
    endpoint_enc BLOB NOT NULL,
    created_at INTEGER NOT NULL,
    failures INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX push_sub_member ON push_sub(member_id);
  `,
  // M10: data-minimal evaluation (F-64) and reports (F-62). metrics_ok: the person's opt-in; a
  // couple counts only when both agreed. metric_day holds one aggregate row per day and metric,
  // no couple, person, device or content. report: which question, which reason, which day; the
  // dedupe value is a keyed hash, so a person cannot report the same question twice.
  `
  ALTER TABLE member ADD COLUMN metrics_ok INTEGER NOT NULL DEFAULT 0;
  CREATE TABLE metric_day (
    day TEXT NOT NULL,
    name TEXT NOT NULL,
    couples INTEGER NOT NULL,
    hits INTEGER,
    PRIMARY KEY (day, name)
  );
  CREATE TABLE report (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    question_id TEXT NOT NULL,
    reason TEXT NOT NULL,
    day TEXT NOT NULL,
    dedupe TEXT NOT NULL UNIQUE
  );
  `,
  // M11: share card consent (F-30, F-31) per couple and revealed day. The card itself is drawn on
  // the device and never reaches the server. Both have to agree; a decline or a revocation is final
  // for that day and blocks every further export. Unpairing deletes it with the day (F-42).
  `
  CREATE TABLE share (
    grp_id TEXT NOT NULL,
    date TEXT NOT NULL,
    requested_by TEXT NOT NULL REFERENCES member(id) ON DELETE CASCADE,
    requested_at INTEGER NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('pending', 'approved', 'declined', 'revoked')),
    decided_at INTEGER,
    last_export_at INTEGER,
    PRIMARY KEY (grp_id, date),
    FOREIGN KEY (grp_id, date) REFERENCES daily(grp_id, date) ON DELETE CASCADE
  );
  `,
  // M13: passkeys per person (F-01). Only the credential id and the public key are stored, no name
  // and no device label. Unpairing deletes them with the person (F-42).
  `
  CREATE TABLE passkey (
    id TEXT PRIMARY KEY,
    member_id TEXT NOT NULL REFERENCES member(id) ON DELETE CASCADE,
    credential_id TEXT NOT NULL UNIQUE,
    public_key BLOB NOT NULL,
    counter INTEGER NOT NULL,
    transports TEXT,
    created_at INTEGER NOT NULL,
    last_used_at INTEGER
  );
  CREATE INDEX passkey_member ON passkey (member_id);
  `,
  // M15: live vacation planning (F-91). done_at now means "submitted": from then on the own days
  // are visible to the other person. Matches apply at once; kinds_enc holds the kind of each
  // shared day with who proposed it and whether the other agreed. The proposal and confirmation
  // columns of migration 5 are no longer used.
  `
  ALTER TABLE vacation_plan ADD COLUMN kinds_enc BLOB;
  `,
  // M16: own preferences (F-92), only with own consent (a row exists = consent given), encrypted.
  // Deleted with the member and the couple (F-42).
  `
  CREATE TABLE preference (
    member_id TEXT PRIMARY KEY REFERENCES member(id) ON DELETE CASCADE,
    grp_id TEXT NOT NULL REFERENCES grp(id) ON DELETE CASCADE,
    answers_enc BLOB NOT NULL,
    updated_at INTEGER NOT NULL
  );
  `,
  // M17a: own travel modes and longest trip (F-92), with the preferences consent, encrypted.
  // Vetoed ideas of the couple (F-93): no sender is stored, so nobody can tell who vetoed.
  `
  ALTER TABLE preference ADD COLUMN travel_enc BLOB;
  CREATE TABLE idea_veto (
    grp_id TEXT NOT NULL REFERENCES grp(id) ON DELETE CASCADE,
    idea_id TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (grp_id, idea_id)
  );
  `,
  // M17b (F-97): ideas each person keeps (a heart). Only ideas both kept leave the server as a
  // match; a one-sided heart never does. Own ideas of the couple, encrypted (N-04).
  // Both go with the member or the couple (F-42).
  `
  CREATE TABLE idea_like (
    member_id TEXT NOT NULL REFERENCES member(id) ON DELETE CASCADE,
    grp_id TEXT NOT NULL REFERENCES grp(id) ON DELETE CASCADE,
    idea_id TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (member_id, idea_id)
  );
  CREATE INDEX idea_like_grp ON idea_like (grp_id);
  CREATE TABLE own_idea (
    id TEXT PRIMARY KEY,
    grp_id TEXT NOT NULL REFERENCES grp(id) ON DELETE CASCADE,
    created_by TEXT NOT NULL,
    data_enc BLOB NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX own_idea_grp ON own_idea (grp_id);
  `,
  // M17c (F-99): own budget per plan (amount, "shared"), encrypted. Reviews of a day ("Wie
  // war's?"), encrypted, shown to the other person only once both answered. Both go with the plan.
  `
  ALTER TABLE vacation_member ADD COLUMN budget_enc BLOB;
  CREATE TABLE day_review (
    plan_id TEXT NOT NULL REFERENCES vacation_plan(id) ON DELETE CASCADE,
    day TEXT NOT NULL,
    member_id TEXT NOT NULL REFERENCES member(id) ON DELETE CASCADE,
    data_enc BLOB NOT NULL,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (plan_id, day, member_id)
  );
  `,
  // M18b (F-94): Plus as a gift. Only the keyed hash of the code is stored; no buyer, no email,
  // no name. A redeemed gift becomes a license of the person who redeemed it (source 'gift').
  // Test codes (source 'test') come from the server command and can be removed with their licenses.
  // SQLite cannot change a CHECK, so the license table is rebuilt with 'gift' as a source.
  `
  CREATE TABLE license_new (
    id TEXT PRIMARY KEY,
    owner_claim TEXT NOT NULL,
    source TEXT NOT NULL CHECK (source IN ('stripe', 'fake', 'play', 'gift')),
    plan TEXT NOT NULL CHECK (plan IN ('month', 'year', 'lifetime')),
    status TEXT NOT NULL CHECK (status IN ('incomplete', 'active', 'ended')),
    customer TEXT,
    ref TEXT UNIQUE,
    period_end INTEGER,
    cancel_at_period_end INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  INSERT INTO license_new SELECT id, owner_claim, source, plan, status, customer, ref, period_end, cancel_at_period_end, created_at, updated_at FROM license;
  DROP TABLE license;
  ALTER TABLE license_new RENAME TO license;
  CREATE INDEX license_owner ON license(owner_claim);
  CREATE TABLE gift (
    id TEXT PRIMARY KEY,
    code_hash TEXT NOT NULL UNIQUE,
    plan TEXT NOT NULL CHECK (plan IN ('year', 'lifetime')),
    source TEXT NOT NULL CHECK (source IN ('stripe', 'fake', 'test')),
    status TEXT NOT NULL CHECK (status IN ('pending', 'paid', 'redeemed')),
    ref TEXT UNIQUE,
    created_at INTEGER NOT NULL,
    paid_at INTEGER,
    expires_at INTEGER,
    redeemed_at INTEGER,
    license_id TEXT
  );
  `,
  // M18b part 2: bought gifts. The server makes the code and keeps it encrypted until it is
  // redeemed, so the buyer can open it again with the secret from the purchase link; only the
  // hash of that secret is stored. Unpaid purchases are removed after a day.
  `
  ALTER TABLE gift ADD COLUMN code_enc BLOB;
  ALTER TABLE gift ADD COLUMN secret_hash TEXT;
  `,
  // M18c (F-94, F-30, F-31): consent for the date-match card of a heart day ("match:<plan>:<day>")
  // and for "Euer Jahr in Herzen" ("year:<YYYY>"). Same rules as the share card; the card itself
  // is drawn on the device. Goes with the couple (F-42) and with the plan or heart day.
  `
  CREATE TABLE card_share (
    grp_id TEXT NOT NULL REFERENCES grp(id) ON DELETE CASCADE,
    subject TEXT NOT NULL,
    requested_by TEXT NOT NULL REFERENCES member(id) ON DELETE CASCADE,
    requested_at INTEGER NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('pending', 'approved', 'declined', 'revoked')),
    decided_at INTEGER,
    last_export_at INTEGER,
    PRIMARY KEY (grp_id, subject)
  );
  `,
  // M18f (A-12, F-61): the operator's review of the catalogues. Sign-in links and sessions are
  // stored as keyed hashes only. Decisions hold catalogue texts, never anything of a couple.
  `
  CREATE TABLE review_login (
    code_hash TEXT PRIMARY KEY,
    expires_at INTEGER NOT NULL
  );
  CREATE TABLE review_session (
    token_hash TEXT PRIMARY KEY,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
  );
  CREATE TABLE review_decision (
    catalogue TEXT NOT NULL CHECK (catalogue IN ('questions', 'quiz', 'ideas')),
    item_id TEXT NOT NULL,
    decision TEXT NOT NULL CHECK (decision IN ('approved', 'edited', 'retired')),
    edit TEXT,
    note TEXT,
    decided_at INTEGER NOT NULL,
    PRIMARY KEY (catalogue, item_id)
  );
  `,
  // M18e (F-100): the remote quiz. At most one round per couple; the choices are encrypted and
  // never leave the server before both are done (A-02). The round is deleted once both have seen
  // the result, when someone ends it, or with the couple (F-42).
  `
  CREATE TABLE quiz_round (
    grp_id TEXT PRIMARY KEY REFERENCES grp(id) ON DELETE CASCADE,
    started_by TEXT NOT NULL REFERENCES member(id) ON DELETE CASCADE,
    started_at INTEGER NOT NULL,
    question_ids TEXT NOT NULL
  );
  CREATE TABLE quiz_answer (
    grp_id TEXT NOT NULL REFERENCES quiz_round(grp_id) ON DELETE CASCADE,
    member_id TEXT NOT NULL REFERENCES member(id) ON DELETE CASCADE,
    answers BLOB NOT NULL,
    done_at INTEGER NOT NULL,
    seen_at INTEGER,
    PRIMARY KEY (grp_id, member_id)
  );
  `,
  // M20 (F-101): the plan as a calendar. One plan per couple is the calendar ("main"), its range
  // grows with time. Half days off are a list of their own, encrypted like the whole days.
  `
  ALTER TABLE vacation_plan ADD COLUMN main INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE vacation_member ADD COLUMN halves_enc BLOB;
  `,
  // M20 (F-101): days off that cost no leave (overtime, flexitime), a private list of their own.
  `
  ALTER TABLE vacation_member ADD COLUMN comp_enc BLOB;
  `,
  // M21: sign in on a new device with the personal passphrase alone, found by its keyed hash.
  `
  CREATE INDEX IF NOT EXISTS member_personal_hash ON member (personal_hash);
  `,
  // M21: the vault key, wrapped on the device (never readable here): once with the key from the
  // personal passphrase, and once per passkey with its PRF output.
  `
  ALTER TABLE member ADD COLUMN vault_wrap BLOB;
  ALTER TABLE passkey ADD COLUMN vault_wrap BLOB;
  `,
  // M23 (F-47): memorial mode of one person: no reminders, no prompts, the data stays.
  `
  ALTER TABLE member ADD COLUMN memorial_since INTEGER;
  `,
  // M24 (F-16): own questions to the other person. Text and answers encrypted; the other person's
  // answer only once both have answered (A-02). Either person can delete a question for both.
  `
  CREATE TABLE own_question (
    id TEXT PRIMARY KEY,
    grp_id TEXT NOT NULL REFERENCES grp(id) ON DELETE CASCADE,
    author_id TEXT NOT NULL REFERENCES member(id) ON DELETE CASCADE,
    text_enc BLOB NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX own_question_grp ON own_question (grp_id);
  CREATE TABLE own_answer (
    question_id TEXT NOT NULL REFERENCES own_question(id) ON DELETE CASCADE,
    member_id TEXT NOT NULL REFERENCES member(id) ON DELETE CASCADE,
    value_enc BLOB NOT NULL,
    answered_at INTEGER NOT NULL,
    PRIMARY KEY (question_id, member_id)
  );
  `,
  // M25 (F-102): weekly check-in. One row per person and period (the date the week's check-in
  // opened); answers encrypted; the other person's only once both answered (A-02).
  `
  CREATE TABLE checkin_answer (
    grp_id TEXT NOT NULL REFERENCES grp(id) ON DELETE CASCADE,
    period TEXT NOT NULL,
    member_id TEXT NOT NULL REFERENCES member(id) ON DELETE CASCADE,
    value_enc BLOB NOT NULL,
    answered_at INTEGER NOT NULL,
    PRIMARY KEY (grp_id, period, member_id)
  );
  `,
  // M26 (F-103): household estimate. One open round per couple; own task texts and assessments
  // encrypted; the other person's assessment only once both are done (A-02). A revealed round is
  // kept only if both want it; otherwise the next round deletes it.
  `
  CREATE TABLE house_round (
    id TEXT PRIMARY KEY,
    grp_id TEXT NOT NULL REFERENCES grp(id) ON DELETE CASCADE,
    started_at INTEGER NOT NULL,
    kept INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX house_round_grp ON house_round (grp_id);
  CREATE TABLE house_task (
    id TEXT PRIMARY KEY,
    round_id TEXT NOT NULL REFERENCES house_round(id) ON DELETE CASCADE,
    key TEXT,
    text_enc BLOB,
    added_by TEXT REFERENCES member(id) ON DELETE CASCADE,
    pos INTEGER NOT NULL
  );
  CREATE TABLE house_answer (
    round_id TEXT NOT NULL REFERENCES house_round(id) ON DELETE CASCADE,
    member_id TEXT NOT NULL REFERENCES member(id) ON DELETE CASCADE,
    value_enc BLOB NOT NULL,
    done_at INTEGER NOT NULL,
    keep INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (round_id, member_id)
  );
  `,
  // M27 (F-104): important shared days. A proposal applies once the other person agrees (F-82);
  // either person removes a day for both. Titles encrypted.
  `
  CREATE TABLE special_day (
    id TEXT PRIMARY KEY,
    grp_id TEXT NOT NULL REFERENCES grp(id) ON DELETE CASCADE,
    title_enc BLOB NOT NULL,
    date TEXT NOT NULL,
    proposed_by TEXT REFERENCES member(id) ON DELETE CASCADE,
    created_at INTEGER NOT NULL,
    agreed_at INTEGER
  );
  CREATE INDEX special_day_grp ON special_day (grp_id);
  `,
  // M27 (F-104): own wish lists. The other person may reserve a wish; the owner's view never
  // includes reserved_by (the surprise stays). Texts encrypted.
  `
  CREATE TABLE wish (
    id TEXT PRIMARY KEY,
    grp_id TEXT NOT NULL REFERENCES grp(id) ON DELETE CASCADE,
    owner_id TEXT NOT NULL REFERENCES member(id) ON DELETE CASCADE,
    text_enc BLOB NOT NULL,
    reserved_by TEXT REFERENCES member(id) ON DELETE SET NULL,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX wish_grp ON wish (grp_id);
  `,
  // M29 (F-22): couple time planner. Per person the free times of a typical week, encrypted;
  // only times, never who or why.
  `
  CREATE TABLE couple_time (
    member_id TEXT PRIMARY KEY REFERENCES member(id) ON DELETE CASCADE,
    grp_id TEXT NOT NULL REFERENCES grp(id) ON DELETE CASCADE,
    pattern_enc BLOB NOT NULL,
    updated_at INTEGER NOT NULL
  );
  `,
];

export function openDb(dataDir: string | ":memory:"): DB {
  const db = new Database(dataDir === ":memory:" ? ":memory:" : path.join(dataDir, "miteinander.db"));
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  // Deleted content is overwritten in the file, not just unlinked (F-42, A-03, A-04).
  db.pragma("secure_delete = ON");
  db.pragma("busy_timeout = 5000");
  migrate(db);
  return db;
}

function migrate(db: DB): void {
  const current = db.pragma("user_version", { simple: true }) as number;
  for (let v = current; v < MIGRATIONS.length; v++) {
    db.transaction(() => {
      db.exec(MIGRATIONS[v]!);
      db.pragma(`user_version = ${v + 1}`);
    })();
  }
}
