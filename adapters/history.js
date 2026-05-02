// history.js — Shared SQLite writer for River event history.
//
// Both adapters call write() after classifying an event.
// Runs unconditionally — events are recorded even when the
// Duerelay listen_only gate drops them (no listeners).

import Database from "better-sqlite3";
import { mkdirSync } from "fs";
import { dirname } from "path";

const DB_PATH = "/home/ubuntu/project_river/data/history.db";
const RETENTION_DAYS = 7;

// Ensure data dir exists
mkdirSync(dirname(DB_PATH), { recursive: true });

const db = new Database(DB_PATH);
db.pragma("journal_mode = WAL");
db.pragma("synchronous = NORMAL");

db.exec(`
  CREATE TABLE IF NOT EXISTS events (
    id     TEXT PRIMARY KEY,
    strand TEXT NOT NULL,
    domain TEXT NOT NULL,
    weight REAL DEFAULT 0,
    ref    TEXT,
    meta   TEXT,
    ts     TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_events_ts ON events(ts);
  CREATE INDEX IF NOT EXISTS idx_events_strand ON events(strand);
`);

const _insert = db.prepare(`
  INSERT OR IGNORE INTO events (id, strand, domain, weight, ref, meta, ts)
  VALUES (?, ?, ?, ?, ?, ?, ?)
`);

const _prune = db.prepare(`DELETE FROM events WHERE ts < ?`);

function write({ id, strand, domain, weight, ref, meta }) {
  const ts = new Date().toISOString();
  try {
    _insert.run(id, strand, domain, weight ?? 0, ref ?? null, meta ? JSON.stringify(meta) : null, ts);
  } catch { /* ignore dupes / transient errors */ }
}

function prune() {
  const cutoff = new Date(Date.now() - RETENTION_DAYS * 86400000).toISOString();
  const info = _prune.run(cutoff);
  if (info.changes > 0) console.log(`[history] pruned ${info.changes} events older than ${RETENTION_DAYS}d`);
}

// Prune on startup and every hour
prune();
setInterval(prune, 3600000);

export { write, prune };
