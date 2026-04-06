// history-api.js — Read-only REST API for River event history.
//
// Serves historical events from the SQLite database so the
// River frontend can do time-scrub (rewind/replay).

import { createServer } from "http";
import Database from "better-sqlite3";

const PORT = parseInt(process.env.HISTORY_PORT || "4100", 10);
const DB_PATH = "/home/ubuntu/project_river/data/history.db";

const db = new Database(DB_PATH, { readonly: true });
db.pragma("journal_mode = WAL");

const _queryEvents = db.prepare(`
  SELECT id, strand, domain, weight, ref, meta, ts
  FROM events
  WHERE ts >= ? AND ts <= ?
  ORDER BY ts ASC
  LIMIT ?
`);

const _queryStrand = db.prepare(`
  SELECT id, strand, domain, weight, ref, meta, ts
  FROM events
  WHERE ts >= ? AND ts <= ? AND strand = ?
  ORDER BY ts ASC
  LIMIT ?
`);

const _queryRange = db.prepare(`
  SELECT MIN(ts) as oldest, MAX(ts) as newest, COUNT(*) as total
  FROM events
`);

function json(res, status, data) {
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": "*",
  });
  res.end(JSON.stringify(data));
}

function parseUrl(url) {
  try { return new URL(url, "http://localhost"); } catch { return null; }
}

const server = createServer((req, res) => {
  if (req.method === "OPTIONS") {
    res.writeHead(204, {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
    });
    return res.end();
  }

  const u = parseUrl(req.url);
  if (!u) return json(res, 400, { error: "bad url" });

  const path = u.pathname.replace(/\/+$/, "");

  if (req.method === "GET" && path === "/river/api/range") {
    const row = _queryRange.get();
    return json(res, 200, row || { oldest: null, newest: null, total: 0 });
  }

  if (req.method === "GET" && path === "/river/api/history") {
    const from = u.searchParams.get("from");
    const to = u.searchParams.get("to");
    if (!from || !to) return json(res, 400, { error: "from and to required (ISO 8601)" });

    const limit = Math.min(parseInt(u.searchParams.get("limit") || "2000", 10), 5000);
    const strand = u.searchParams.get("strand");

    const rows = strand
      ? _queryStrand.all(from, to, strand, limit)
      : _queryEvents.all(from, to, limit);

    // Parse meta JSON for each row
    for (const r of rows) {
      if (r.meta) try { r.meta = JSON.parse(r.meta); } catch { r.meta = null; }
    }

    return json(res, 200, { count: rows.length, events: rows });
  }

  json(res, 404, { error: "not found" });
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`[history-api] listening on 127.0.0.1:${PORT}`);
});

process.on("SIGINT", () => { db.close(); process.exit(0); });
process.on("SIGTERM", () => { db.close(); process.exit(0); });
