// wikipedia.js — Wikipedia EventStream → classify → POST Duerelay.
//
// Connects to Wikimedia's recentchange SSE, pre-filters, classifies
// via Ollama (text) or rules (structured), posts to Duerelay ingest.

import { EventSource } from "eventsource";
import { CONFIG } from "./config.js";
import { classifyLLM, classifyRule, enqueue, queueStats, warmup } from "./classify.js";
import { write as historyWrite } from "./history.js";

const STREAM_URL = "https://stream.wikimedia.org/v2/stream/recentchange";
const WIKIS = new Set(["enwiki", "dewiki", "frwiki"]);

// Category → River domain mapping
const DOMAIN_MAP = {
  routine: "flow.metric",
  update:  "flow.ingest",
  notable: "state.shift",
  alert:   "alert.trip",
  crisis:  "alert.open",
};

let _es = null;
let _stats = { processed: 0, classified: 0, posted: 0, dropped: 0, errors: 0 };

// ── Pre-filter + classify ─────────────────────────���──────────────
function _preFilter(raw) {
  if (!raw.wiki || !WIKIS.has(raw.wiki)) return null;
  if (raw.namespace !== 0) return null;
  if (raw.bot) return null;
  return raw;
}

async function _classifyEvent(raw) {
  const comment = (raw.comment || "").toLowerCase();
  const delta = Math.abs((raw.length?.new || 0) - (raw.length?.old || 0));

  // Rule-based fast paths
  if (comment.includes("revert") || comment.includes("rvv") || comment.includes("undid")) {
    return classifyRule("alert", 0.65, [raw.title]);
  }
  if (raw.type === "new") {
    return classifyRule("notable", 0.5, [raw.title]);
  }
  if (raw.minor) {
    return classifyRule("routine", 0.1, []);
  }
  if (delta > 500) {
    return classifyRule("update", 0.35, [raw.title]);
  }
  // Log actions (block/delete)
  if (raw.type === "log") {
    const act = (raw.log_action || "").toLowerCase();
    if (act === "block" || act === "delete") {
      return classifyRule("alert", 0.7, [raw.title]);
    }
    return null;
  }

  // LLM classification for ambiguous edits
  const text = `${raw.title}: ${raw.comment || "edited"}`;
  return classifyLLM(text);
}

// ── POST to Duerelay ─────────────────────────────��───────────────
async function _postEvent(raw, classification) {
  const domain = DOMAIN_MAP[classification.category] || "flow.metric";
  const eventKey = `wiki_${raw.id || Date.now()}_${raw.revision?.new || 0}`;
  const payload = {
    domain,
    ref: raw.title,
    source_label: "wikipedia",
    wiki: raw.wiki,
    event_key: eventKey,
    meta: {
      category: classification.category,
      severity: classification.severity,
      entities: classification.entities,
      type: raw.type,
      user: raw.user,
      delta: Math.abs((raw.length?.new || 0) - (raw.length?.old || 0)),
      comment: (raw.comment || "").slice(0, 200),
    },
  };

  const res = await fetch(CONFIG.DUERELAY_INGEST_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Duerelay-Ingest-Key": CONFIG.DUERELAY_INGEST_KEY,
      "x-event-key": eventKey,
    },
    body: JSON.stringify(payload),
  });

  if (res.ok || res.status === 409) {
    _stats.posted++;
  } else if (res.status === 429) {
    _stats.errors++;
    await new Promise(r => setTimeout(r, 3000)); // back off on rate limit
  } else {
    _stats.errors++;
    if (_stats.errors <= 5) console.error(`[post] ${res.status} ${await res.text().catch(() => "")}`);
  }
}

// ── Process one event ──────────────────────���─────────────────────
async function _processEvent(raw) {
  _stats.processed++;
  const classification = await _classifyEvent(raw);
  if (!classification) return;
  _stats.classified++;
  const domain = DOMAIN_MAP[classification.category] || "flow.metric";
  historyWrite({
    id: `wiki_${raw.id || Date.now()}_${raw.revision?.new || 0}`,
    strand: raw.wiki,
    domain,
    weight: classification.severity,
    ref: raw.title,
    meta: { category: classification.category, type: raw.type, user: raw.user, delta: Math.abs((raw.length?.new || 0) - (raw.length?.old || 0)), comment: (raw.comment || "").slice(0, 200) },
  });
  await _postEvent(raw, classification);
}

// ── SSE connection ───────────────────────────────────────────────
function start() {
  if (_es) return;
  console.log("[wikipedia] connecting to", STREAM_URL);
  console.log("[wikipedia] wikis:", [...WIKIS].join(", "));
  console.log("[wikipedia] duerelay:", CONFIG.DUERELAY_INGEST_URL);

  _es = new EventSource(STREAM_URL);

  _es.onmessage = (evt) => {
    let raw;
    try { raw = JSON.parse(evt.data); } catch { return; }
    if (!_preFilter(raw)) return;

    const queued = enqueue(() => _processEvent(raw));
    if (!queued) _stats.dropped++;
  };

  _es.onerror = (err) => {
    console.error("[wikipedia] SSE error, will reconnect...", err?.message || "");
  };

  // Stats logger
  setInterval(() => {
    const qs = queueStats();
    console.log(`[stats] processed=${_stats.processed} classified=${_stats.classified} posted=${_stats.posted} dropped=${_stats.dropped} errors=${_stats.errors} queue=${qs.pending}/${qs.active}`);
  }, 60000);
}

function stop() {
  if (_es) { _es.close(); _es = null; }
}

// ── Main ─────────────────────────────────────────────────────────
console.log("[wikipedia] warming up Ollama...");
await warmup();
console.log("[wikipedia] ready");

if (!CONFIG.DUERELAY_INGEST_KEY) {
  console.warn("[wikipedia] WARNING: no DUERELAY_INGEST_KEY set — posts will fail");
}

start();

// Graceful shutdown
process.on("SIGINT", () => { stop(); process.exit(0); });
process.on("SIGTERM", () => { stop(); process.exit(0); });
