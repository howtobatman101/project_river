// intent.js — Parse chat text into structured intents.
//
// Returns { type, params } or null if no pattern matches.
// Unmatched text falls through to existing probe/ollama logic.

// ── Time helpers ────────────────────────────────────────────────────

function _todayUTC(hhmm) {
  const [h, m] = hhmm.split(":").map(Number);
  const d = new Date();
  d.setUTCHours(h, m, 0, 0);
  return d.toISOString();
}

function _yesterdayUTC(hhmm) {
  const [h, m] = hhmm.split(":").map(Number);
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - 1);
  d.setUTCHours(h, m, 0, 0);
  return d.toISOString();
}

function _relativeISO(n, unit) {
  const ms = { s: 1000, m: 60000, h: 3600000, d: 86400000 }[unit] || 60000;
  return new Date(Date.now() - n * ms).toISOString();
}

// ── Pattern table ───────────────────────────────────────────────────

const PATTERNS = [
  // Time-ranged event list: "events from 12:46 to 13:24"
  { type: "events",
    re: /events?\s+(?:from\s+)?(\d{1,2}:\d{2})\s+(?:to|until|-)\s+(\d{1,2}:\d{2})/i,
    extract: (m) => ({ from: _todayUTC(m[1]), to: _todayUTC(m[2]) }) },

  // "events yesterday 18:00 to 20:00"
  { type: "events",
    re: /events?\s+yesterday\s+(\d{1,2}:\d{2})\s+(?:to|until|-)\s+(\d{1,2}:\d{2})/i,
    extract: (m) => ({ from: _yesterdayUTC(m[1]), to: _yesterdayUTC(m[2]) }) },

  // Relative: "events last 2h", "deliveries last 30m"
  { type: "events",
    re: /(?:events?|deliveries)\s+last\s+(\d+)\s*(s|m|h|d)/i,
    extract: (m) => ({ from: _relativeISO(parseInt(m[1]), m[2]), to: new Date().toISOString() }) },

  // Status-filtered: "failed events", "retrying deliveries"
  { type: "events",
    re: /(failed|retrying|pending|succeeded|delivered)\s+(?:events?|deliveries)/i,
    extract: (m) => ({ status: m[1].toLowerCase(), from: _relativeISO(24, "h"), to: new Date().toISOString() }) },

  // "deliveries for endpoint X"
  { type: "deliveries",
    re: /deliveries\s+(?:for\s+)?endpoint\s+(\S+)/i,
    extract: (m) => ({ endpointId: m[1], range: "24h" }) },

  // Entity queries
  { type: "endpoints",
    re: /(?:show\s+)?endpoints?(?:\s+(?:health|map|list))?$/i },

  { type: "endpoint_detail",
    re: /(?:show\s+|inspect\s+)?endpoint\s+(\S+)(?:\s+detail)?/i,
    extract: (m) => ({ endpointId: m[1] }) },

  { type: "sources",
    re: /(?:show\s+)?sources?(?:\s+(?:map|list))?$/i },

  { type: "topology",
    re: /(?:show\s+)?(?:relay\s+)?topology|connections?$/i },

  // Incidents
  { type: "incidents",
    re: /(?:open\s+)?incidents?\s*(?:last\s+(\d+)\s*(h|d))?/i,
    extract: (m) => m[1] ? { range: `${m[1]}${m[2]}` } : { status: "open" } },

  // Metrics
  { type: "metrics",
    re: /(throughput|latency|error[\s-]*rate|p\d+)\s*(?:last\s+(\d+)\s*(h|d))?/i,
    extract: (m) => ({ metric: m[1].replace(/\s+/g, "_"), window: m[2] ? `${m[2]}${m[3]}` : "6h" }) },

  // Event detail: "open event abc123" or "show evt_abc123"
  { type: "event_detail",
    re: /(?:open|show|inspect)\s+(?:event\s+)?([a-f0-9-]{8,36})/i,
    extract: (m) => ({ eventId: m[1] }) },

  // Batch: "open details for 20 random events" or "open 20 random from that list"
  { type: "batch",
    re: /(?:open|show)\s+(?:details?\s+(?:for\s+)?)?(\d+)\s*(random)?\s*(?:events?\s*)?(?:from\s+(?:that\s+)?(?:list)?)?/i,
    extract: (m) => ({ count: parseInt(m[1]), random: !!m[2] }) },

  // Account
  { type: "quota",
    re: /^(?:usage|quota|plan|account|billing)$/i },

  // Audit
  { type: "audit",
    re: /audit\s*(?:log)?\s*(?:last\s+(\d+)\s*(h|d))?/i,
    extract: (m) => m[1] ? { range: `${m[1]}${m[2]}` } : { range: "24h" } },

  // Diagnostics: "why was event X rejected?"
  { type: "diagnostics",
    re: /(?:why|diagnose|diagnos(?:tic|e))\s+(?:was\s+)?(?:event\s+)?([a-f0-9-]{8,36})/i,
    extract: (m) => ({ eventId: m[1] }) },

  // Existing probe (backward compat)
  { type: "probe",
    re: /(?:show\s+lane|catch\s+last|what.*flowing)/i },
];

// ── Assembly management commands ────────────────────────────────────

const MGMT_PATTERNS = [
  // /clearall
  { type: "clearall", re: /^\/?clearall$/i },

  // /clear <name>
  { type: "clear_one", re: /^\/?clear\s+(\w{3,4})$/i,
    extract: (m) => ({ name: m[1] }) },

  // pin <name>
  { type: "pin", re: /^\/?pin\s+(\w{3,4})$/i,
    extract: (m) => ({ name: m[1] }) },

  // unpin <name>
  { type: "unpin", re: /^\/?unpin\s+(\w{3,4})$/i,
    extract: (m) => ({ name: m[1] }) },

  // Cross-assembly analysis: "compare abc vs xyz"
  { type: "compare",
    re: /compare\s+(\w{3,4})\s+(?:vs|and|with)\s+(\w{3,4})/i,
    extract: (m) => ({ a: m[1], b: m[2] }) },

  // "find failing patterns in abc"
  { type: "analyze",
    re: /(?:find|show|analyze|analyse)\s+(?:failing\s+)?(?:patterns?|trends?|anomal(?:y|ies))\s+(?:in|for|from)\s+(\w{3,4})/i,
    extract: (m) => ({ name: m[1] }) },

  // "in depth analysis for abc"
  { type: "analyze",
    re: /(?:in[\s-]?depth|deep|detailed?)\s+(?:analysis|inspect(?:ion)?)\s+(?:for|of|on)\s+(\w{3,4})/i,
    extract: (m) => ({ name: m[1] }) },
];

// ── Name generator — short, phonetic, easy to type ──────────────────

const C = "bdfghjklmnprstvwxz";
const V = "aeiou";
let _nameIdx = 0;

function generateName() {
  // 3-char CVC pattern: bak, cev, dif, gox, ...
  const i = _nameIdx++;
  const c1 = C[i % C.length];
  const v1 = V[Math.floor(i / C.length) % V.length];
  const c2 = C[(i * 7 + 3) % C.length];
  return c1 + v1 + c2;
}

function resetNames() { _nameIdx = 0; }

// ── Public API ──────────────────────────────────────────────────────

function parse(text) {
  const trimmed = text.trim();
  if (!trimmed) return null;

  // Check management commands first
  for (const p of MGMT_PATTERNS) {
    const m = trimmed.match(p.re);
    if (m) return { type: p.type, params: p.extract ? p.extract(m) : {} };
  }

  // Then data intents
  for (const p of PATTERNS) {
    const m = trimmed.match(p.re);
    if (m) return { type: p.type, params: p.extract ? p.extract(m) : {} };
  }

  return null;
}

export { parse, generateName, resetNames };
