// binance.js — Binance trade stream → classify → POST Duerelay.
//
// Connects to Binance WebSocket for BTC/USDT + ETH/USDT trades.
// Classifies by trade size and price movement. Pure rules, no LLM.

import WebSocket from "ws";
import { CONFIG } from "./config.js";
import { write as historyWrite } from "./history.js";

const BINANCE_KEY = process.env.BINANCE_INGEST_KEY || "";
const INGEST_URL = CONFIG.DUERELAY_INGEST_URL;

// Subscribe to multiple trade streams via combined stream
const STREAMS = ["btcusdt@trade", "ethusdt@trade"];
const WS_URL = `wss://stream.binance.com:9443/stream?streams=${STREAMS.join("/")}`;

// ── Classification thresholds (USD value of trade) ───────────────
// Tiny trades are noise, skip them. Classify the rest by value.
const MIN_VALUE_USD = 500;

function classifyTrade(symbol, price, qty) {
  const value = price * qty;
  if (value < MIN_VALUE_USD) return null; // skip noise

  if (value >= 500_000) return { domain: "alert.open",   severity: 1.0, label: "whale trade" };
  if (value >= 100_000) return { domain: "alert.trip",   severity: 0.7, label: "large trade" };
  if (value >= 10_000)  return { domain: "state.shift",  severity: 0.45, label: "notable trade" };
  if (value >= 1_000)   return { domain: "flow.ingest",  severity: 0.25, label: "trade" };
  return                       { domain: "flow.metric",  severity: 0.1, label: "small trade" };
}

// ── State ────────────────────────────────────────────────────────
let _ws = null;
let _stats = { received: 0, classified: 0, posted: 0, skipped: 0, errors: 0, queued: 0 };
let _reconnectDelay = 1000;

// ── Send queue — drains at a steady rate to avoid server-side 429s ──
const SEND_RATE_MS = 1000;          // 1 event/sec (shares rate bucket with wikipedia adapter)
const SEND_QUEUE_MAX = 60;         // ~60 seconds of buffer
const _sendQueue = [];
let _draining = false;

function enqueueEvent(trade, classification) {
  if (_sendQueue.length >= SEND_QUEUE_MAX) { _stats.skipped++; return; }
  _sendQueue.push({ trade, classification });
  _stats.queued = _sendQueue.length;
  if (!_draining) drainQueue();
}

async function drainQueue() {
  _draining = true;
  while (_sendQueue.length > 0) {
    const { trade, classification } = _sendQueue.shift();
    _stats.queued = _sendQueue.length;
    await postEvent(trade, classification);
    if (_sendQueue.length > 0) await sleep(SEND_RATE_MS);
  }
  _draining = false;
}

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

// ── POST to Duerelay ─────────────────────────────────────────────
async function postEvent(trade, classification) {
  const symbol = trade.s;
  const eventKey = `bnc_${trade.t}_${symbol}`;
  const payload = {
    domain: classification.domain,
    ref: `${symbol} ${classification.label}`,
    source_label: "binance",
    event_key: eventKey,
    meta: {
      symbol,
      price: trade.p,
      quantity: trade.q,
      value_usd: (parseFloat(trade.p) * parseFloat(trade.q)).toFixed(2),
      severity: classification.severity,
      buyer_maker: trade.m,
      trade_id: trade.t,
      trade_time: new Date(trade.T).toISOString(),
    },
  };

  try {
    const res = await fetch(INGEST_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Duerelay-Ingest-Key": BINANCE_KEY,
        "x-event-key": eventKey,
      },
      body: JSON.stringify(payload),
    });

    if (res.ok || res.status === 409) {
      _stats.posted++;
    } else if (res.status === 429) {
      _stats.errors++;
      await sleep(3000); // back off on rate limit
    } else {
      _stats.errors++;
      if (_stats.errors <= 5) console.error(`[post] ${res.status} ${await res.text().catch(() => "")}`);
    }
  } catch (err) {
    _stats.errors++;
    if (_stats.errors <= 5) console.error("[post] error:", err.message);
  }
}

// ── WebSocket connection ─────────────────────────────────────────
function connect() {
  if (_ws) return;
  console.log("[binance] connecting to", WS_URL);

  _ws = new WebSocket(WS_URL);

  _ws.on("open", () => {
    console.log("[binance] connected");
    _reconnectDelay = 1000;
  });

  _ws.on("message", (raw) => {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }

    // Combined stream format: { stream: "btcusdt@trade", data: { ... } }
    const trade = msg.data;
    if (!trade || !trade.e || trade.e !== "trade") return;

    _stats.received++;
    const price = parseFloat(trade.p);
    const qty = parseFloat(trade.q);
    const classification = classifyTrade(trade.s, price, qty);
    if (!classification) { _stats.skipped++; return; }

    _stats.classified++;
    historyWrite({
      id: `bnc_${trade.t}_${trade.s}`,
      strand: "binance",
      domain: classification.domain,
      weight: classification.severity,
      ref: `${trade.s} ${classification.label}`,
      meta: { symbol: trade.s, price: trade.p, quantity: trade.q, value_usd: (price * qty).toFixed(2), buyer_maker: trade.m },
    });
    enqueueEvent(trade, classification);
  });

  _ws.on("close", (code) => {
    console.log(`[binance] disconnected (${code}), reconnecting in ${_reconnectDelay}ms...`);
    _ws = null;
    setTimeout(connect, _reconnectDelay);
    _reconnectDelay = Math.min(_reconnectDelay * 2, 30000);
  });

  _ws.on("error", (err) => {
    console.error("[binance] ws error:", err.message);
  });
}

function stop() {
  if (_ws) { _ws.close(); _ws = null; }
}

// ── Main ─────────────────────────────────────────────────────────
if (!BINANCE_KEY) {
  console.warn("[binance] WARNING: no BINANCE_INGEST_KEY set — posts will fail");
}

console.log("[binance] streams:", STREAMS.join(", "));
console.log("[binance] duerelay:", INGEST_URL);
connect();

// Stats logger
setInterval(() => {
  console.log(`[stats] received=${_stats.received} classified=${_stats.classified} posted=${_stats.posted} skipped=${_stats.skipped} errors=${_stats.errors} queued=${_stats.queued}`);
}, 60000);

// Graceful shutdown
process.on("SIGINT", () => { stop(); process.exit(0); });
process.on("SIGTERM", () => { stop(); process.exit(0); });
