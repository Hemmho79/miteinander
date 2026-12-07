// SQLite access. All SQL lives here or in the repositories; migrations run at start.
import Database from "better-sqlite3";
import path from "node:path";

export type DB = Database.Database;

// Append only. Each entry runs once, in order, inside a transaction.
const MIGRATIONS: string[] = [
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
];

export function openDb(dataDir: string | ":memory:"): DB {
  const db = new Database(dataDir === ":memory:" ? ":memory:" : path.join(dataDir, "miteinander.db"));
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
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
