// app.js — River application. Empty surface that comes alive when data flows.

import * as river from "./river.js";
import * as probe from "./probe.js";
import * as source from "./source.js";
import * as demo from "./river-demo.js";
import * as duerelay from "./duerelay-source.js";
import * as history from "./history-source.js";
import { resolveWiki } from "./resolver.js";
import * as intent from "./intent.js";
import * as assembly from "./assembly.js";

// ── URL params for Duerelay connection ────────────────────────────
const _params = new URLSearchParams(window.location.search);
const _duerelaySourceId = _params.get("source_id");
const _duerelayKey = _params.get("key");

// ── State ──────────────────────────────────────────────────────────
const STATE = {
  mode: "idle",       // idle | demo | live | scrub
  intentTrail: [],
};

// ── DOM ────────────────────────────────────────────────────────────
const $ = (id) => document.getElementById(id);
const topbarMode  = $("topbar-mode");
const topbarInfo  = $("topbar-info");
const clockEl     = $("clock-display");
const chatOverlay = $("chat-overlay");
const chatBubble  = $("chat-bubble");
const chatInput   = $("chat-input");
const sendBtn     = $("send-btn");
const statusDot   = $("status-dot");
const statusText  = $("status-text");
const trailList   = $("trail-list");

// ── Init engine ────────────────────────────────────────────────────
river.init($("river-canvas"));
probe.init(document.querySelector(".river-wrap"));
assembly.init(document.querySelector(".river-wrap"));
source.bind(river.ingest);

// ── Grid background ────────────────────────────────────────────────
(function initGrid() {
  const c = $("grid-bg"), ctx = c.getContext("2d");
  let offset = 0;
  function resize() { c.width = window.innerWidth; c.height = window.innerHeight; }
  resize();
  window.addEventListener("resize", resize);
  function draw() {
    const w = c.width, h = c.height;
    ctx.clearRect(0, 0, w, h);
    ctx.strokeStyle = "rgba(30,50,88,0.5)";
    ctx.lineWidth = 1;
    const sp = 48, o = offset % sp;
    for (let x = o; x < w; x += sp) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke(); }
    for (let y = o; y < h; y += sp) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); }
    const t = Date.now() / 1000;
    ctx.fillStyle = "rgba(31,94,255,0.15)";
    for (let x = o; x < w; x += sp * 3) {
      for (let y = o; y < h; y += sp * 3) {
        const p = 0.5 + 0.5 * Math.sin(t * 1.2 + x * 0.05 + y * 0.03);
        if (p > 0.85) { ctx.globalAlpha = (p - 0.85) * 4; ctx.beginPath(); ctx.arc(x, y, 1.5, 0, Math.PI * 2); ctx.fill(); }
      }
    }
    ctx.globalAlpha = 1;
    offset += 0.1;
    requestAnimationFrame(draw);
  }
  draw();
})();

// Clock
setInterval(() => {
  clockEl.textContent = new Date().toISOString().split("T")[1].split(".")[0] + " UTC";
}, 1000);

// ── Chat overlay toggle ────────────────────────────────────────────
function toggleChat() {
  const hidden = chatOverlay.classList.toggle("hidden");
  chatBubble.classList.toggle("active", !hidden);
  if (!hidden) chatInput.focus();
}

chatBubble.addEventListener("click", toggleChat);

document.addEventListener("keydown", (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key === "k") { e.preventDefault(); toggleChat(); }
  if (e.key === "Escape" && !chatOverlay.classList.contains("hidden")) toggleChat();
});

// ── Mode management ────────────────────────────────────────────────
function startDemo() {
  STATE.mode = "demo";
  topbarMode.className = "topbar-badge demo";
  topbarMode.textContent = "DEMO";
  topbarInfo.textContent = "synthetic data";
  river.start(true);
}

function startLive(label) {
  STATE.mode = "live";
  topbarMode.className = "topbar-badge flowing";
  topbarMode.textContent = "LIVE";
  topbarInfo.textContent = label || "connected";
  river.start(false);
}

// ── Status ─────────────────────────────────────────────────────────
function setStatus(state, text) {
  statusDot.className = "status-dot" + (state ? " " + state : "");
  statusText.textContent = text;
}

// ── Intent trail ───────────────────────────────────────────────────
function rndHash(n = 8) {
  const bytes = new Uint8Array(Math.ceil(n / 2));
  crypto.getRandomValues(bytes);
  return [...bytes].map(b => b.toString(16).padStart(2, "0")).join("").slice(0, n);
}

function recordIntent(action, payload) {
  const prev = STATE.intentTrail.length ? STATE.intentTrail[STATE.intentTrail.length - 1].hash : "0".repeat(16);
  const record = {
    hash: rndHash(16), prev_hash: prev, action, payload,
    timestamp: new Date().toISOString(),
  };
  STATE.intentTrail.push(record);
  renderTrail();
  return record;
}

function renderTrail() {
  if (!STATE.intentTrail.length) {
    trailList.innerHTML = `<div class="empty-state">No interactions yet. Reach into the river.</div>`;
    return;
  }
  trailList.innerHTML = [...STATE.intentTrail].reverse().map(r => `
    <div class="intent-record">
      <div class="intent-action">${r.action}</div>
      <div class="intent-field"><span class="intent-key">hash</span><span class="intent-val">${r.hash}</span></div>
      <div class="intent-field"><span class="intent-key">prev</span><span class="intent-val">${r.prev_hash}</span></div>
    </div>`).join("");
}

// ── Probe parser ───────────────────────────────────────────────────
function tryProbe(msg) {
  const lower = msg.toLowerCase();
  const probeWords = ["show", "inspect", "catch", "grab", "probe", "what", "lane", "stream", "flowing"];
  if (!probeWords.some(w => lower.includes(w))) return false;

  const lanes = river.getLanes();

  // Parse lane reference
  let targetSource = null, laneIndex = null;
  const laneNumMatch = lower.match(/lane\s*(\d+)/);
  const ordinals = { first: 0, second: 1, third: 2, fourth: 3, fifth: 4 };
  const ordMatch = lower.match(/(first|second|third|fourth|fifth)\s*(lane|stream|source)?/);

  if (laneNumMatch) {
    const idx = parseInt(laneNumMatch[1], 10) - 1;
    for (const [src, li] of lanes) { if (li === idx) { targetSource = src; laneIndex = li; break; } }
  } else if (ordMatch) {
    const idx = ordinals[ordMatch[1]];
    for (const [src, li] of lanes) { if (li === idx) { targetSource = src; laneIndex = li; break; } }
  } else if (lanes.size) {
    for (const [src, li] of lanes) {
      if (lower.includes(src.toLowerCase()) || lower.includes(src.slice(0, 8))) { targetSource = src; laneIndex = li; break; }
    }
  }

  // Parse time window
  let lookback = 10000;
  const timeMatch = lower.match(/last\s*(\d+)\s*(s|sec|seconds?|m|min|minutes?)/);
  if (timeMatch) {
    const n = parseInt(timeMatch[1], 10);
    lookback = timeMatch[2].startsWith("m") ? n * 60000 : n * 1000;
  }

  const now = performance.now();
  const filter = { from: now - lookback, to: now };
  if (targetSource) filter.source = targetSource;
  const events = river.probe(filter);

  const laneLabel = targetSource ? `Lane ${(laneIndex ?? 0) + 1}` : "All lanes";
  const timeLabel = lookback < 60000 ? `${lookback / 1000}s` : `${lookback / 60000}m`;
  const label = `${laneLabel} \u00b7 last ${timeLabel} \u00b7 ${events.length} events`;

  probe.createOverlay({ events, label, laneIndex, laneCount: lanes.size || 1 });
  recordIntent("probe", { source: targetSource, lookback, count: events.length });
  setStatus("done", `probed ${events.length} events`);
  setTimeout(() => setStatus("", "ready"), 3000);
  return true;
}

// ── Ask about caught node via Ollama ──────────────────────────────
async function _askAboutNode(question, node, overlayId) {
  const d = node.domain || "unknown", src = node.source || "", ref = node.ref || "";
  const meta = node.meta || {};
  const ctx = `Event: domain=${d}, source=${src}, ref=${ref}. ` +
    Object.entries(meta).filter(([,v]) => v != null).map(([k,v]) => `${k}=${v}`).join(", ");
  const prompt = `You are a webhook delivery analyst. Given this event context:\n${ctx}\n\nAnswer concisely (2-3 sentences max): ${question}`;

  setStatus("", "thinking\u2026");
  try {
    const r = await fetch("/ollama/api/generate", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: "llama3.2:1b", prompt, stream: false }),
    });
    const data = await r.json();
    const answer = data.response?.trim() || "no response";
    probe.appendToOverlay(overlayId, `<div class="probe-chat-q">${_escHtml(question)}</div><div class="probe-chat-a">${_escHtml(answer)}</div>`);
    recordIntent("ask", { question, domain: d });
    setStatus("done", "answered");
  } catch (e) {
    probe.appendToOverlay(overlayId, `<div class="probe-chat-a" style="color:var(--accent2)">ollama unreachable</div>`);
    setStatus("error", "ollama error");
  }
  setTimeout(() => setStatus("", "ready"), 3000);
}

function _escHtml(s) { return String(s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;"); }

// ── Send intent ────────────────────────────────────────────────────
function sendIntent() {
  const msg = chatInput.value.trim();
  if (!msg) return;
  chatInput.value = "";

  const cmd = msg.toLowerCase().replace(/^\//, "").trim();

  // System commands
  if (cmd === "clear" || cmd === "dismiss") {
    probe.clearOverlays();
    setStatus("done", "cleared");
    setTimeout(() => setStatus("", "ready"), 2000);
    return;
  }

  if (cmd === "demo") {
    if (STATE.mode !== "demo") { duerelay.stop(); river.clearStrands(); startDemo(); }
    return;
  }

  if (cmd === "wiki" || cmd === "wikipedia" || cmd === "live" || cmd === "connect") {
    const srcId = _autoSourceId || _duerelaySourceId;
    const epId  = _autoEndpoint;
    const srcKey = _autoKey || _duerelayKey;
    if ((!srcId && !epId) || !srcKey) {
      setStatus("error", "missing connection config");
      setTimeout(() => setStatus("", "ready"), 4000);
      return;
    }
    demo.stop(); duerelay.stop();
    river.clearStrands();
    river.start(false);
    duerelay.start({ sourceId: srcId, endpointId: epId, key: srcKey });
    const label = (cmd === "wiki" || cmd === "wikipedia")
      ? "wikipedia · en de fr · via duerelay"
      : "duerelay";
    startLive(label);
    setStatus("flowing", "connecting to duerelay\u2026");
    setTimeout(() => setStatus("", "ready"), 5000);
    return;
  }

  // ── Intent router ────────────────────────────────────────────────
  const parsed = intent.parse(msg);
  if (parsed) {
    _routeIntent(parsed, msg);
    return;
  }

  // Fallback: probe parser (existing behavior)
  if (tryProbe(msg)) return;

  // Ask about caught node via Ollama
  if (_lastCaughtNode && _lastCaughtOverlayId) {
    _askAboutNode(msg, _lastCaughtNode, _lastCaughtOverlayId);
    return;
  }

  // Wiki mode fallback
  if (STATE.mode === "live") {
    _assembleWiki(msg, "enwiki", null, null, null);
    return;
  }

  setStatus("", "catch a node first, or probe the river");
  setTimeout(() => setStatus("", "ready"), 3000);
}

async function _routeIntent(parsed, rawMsg) {
  const { type, params } = parsed;
  setStatus("", "assembling\u2026");

  try {
    let name = null;
    switch (type) {
      // ── Assembly management ──────────────────────────────────────
      case "clearall":
        assembly.clearAll();
        probe.clearOverlays();
        setStatus("done", "all cleared");
        recordIntent("clearall", {});
        setTimeout(() => setStatus("", "ready"), 2000);
        return;

      case "clear_one":
        if (assembly.clearOne(params.name)) {
          setStatus("done", `cleared ${params.name}`);
        } else {
          setStatus("error", `${params.name} not found`);
        }
        recordIntent("clear", params);
        setTimeout(() => setStatus("", "ready"), 2000);
        return;

      case "pin":
        assembly.togglePin(params.name);
        setStatus("done", `toggled pin ${params.name}`);
        recordIntent("pin", params);
        setTimeout(() => setStatus("", "ready"), 2000);
        return;

      case "unpin":
        assembly.togglePin(params.name);
        setStatus("done", `unpinned ${params.name}`);
        recordIntent("unpin", params);
        setTimeout(() => setStatus("", "ready"), 2000);
        return;

      case "compare":
        // TODO: cross-assembly analysis via Ollama
        setStatus("", `compare ${params.a} vs ${params.b} \u2014 coming soon`);
        recordIntent("compare", params);
        setTimeout(() => setStatus("", "ready"), 3000);
        return;

      case "analyze":
        // TODO: pattern analysis via Ollama
        setStatus("", `analyzing ${params.name} \u2014 coming soon`);
        recordIntent("analyze", params);
        setTimeout(() => setStatus("", "ready"), 3000);
        return;

      // ── Data assemblies ──────────────────────────────────────────
      case "events":
        name = await assembly.assembleEventList(params);
        break;

      case "event_detail":
        name = await assembly.assembleEventDetail(params);
        break;

      case "deliveries":
        name = await assembly.assembleDeliveries(params);
        break;

      case "batch":
        name = await assembly.assembleBatch(params);
        break;

      case "endpoints":
        name = await assembly.assembleEndpoints();
        break;

      case "endpoint_detail":
        name = await assembly.assembleEndpoints();  // list first, then they click
        break;

      case "sources":
        name = await assembly.assembleSources();
        break;

      case "topology":
        name = await assembly.assembleTopology();
        break;

      case "incidents":
        name = await assembly.assembleIncidents(params);
        break;

      case "metrics":
        name = await assembly.assembleMetrics(params);
        break;

      case "quota":
        name = await assembly.assembleQuota();
        break;

      case "audit":
        name = await assembly.assembleAudit(params);
        break;

      case "diagnostics":
        name = await assembly.assembleDiagnostics(params);
        break;

      case "probe":
        tryProbe(rawMsg);
        return;

      default:
        setStatus("", "unknown intent");
        setTimeout(() => setStatus("", "ready"), 2000);
        return;
    }

    recordIntent(type, { ...params, assembly: name });
    setStatus("done", name ? `assembled \u00b7 ${name}` : "assembled");
    setTimeout(() => setStatus("", "ready"), 3000);
  } catch (e) {
    setStatus("error", e.message || "assembly failed");
    setTimeout(() => setStatus("", "ready"), 4000);
  }
}

sendBtn.addEventListener("click", sendIntent);
chatInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); sendIntent(); }
});

// ── Assembly — resolve a topic into a rich overlay ─────────────────
const WIKI_SOURCES = new Set(["enwiki", "dewiki", "frwiki"]);

async function _assembleWiki(title, wikiId, anchorX, anchorY, particleHandle) {
  const overlayId = probe.createAssembly({
    title,
    anchorX, anchorY,
    onClose: (id) => {
      const h = _caughtHandles.get(id);
      if (h) { river.releaseParticle(h); _caughtHandles.delete(id); }
    },
    onDefer: (id) => {
      const h = _caughtHandles.get(id);
      if (h) {
        river.deferParticle(h);
        _caughtHandles.delete(id);
        recordIntent("defer", { domain: h.domain, source: h.source });
        setStatus("done", "deferred");
        setTimeout(() => setStatus("", "ready"), 2000);
      }
    },
    onRelated: (relatedTitle) => {
      _assembleWiki(relatedTitle, wikiId, (anchorX || 200) + 30, (anchorY || 60) + 30, null);
    },
  });
  if (overlayId != null && particleHandle) _caughtHandles.set(overlayId, particleHandle);

  const data = await resolveWiki(title, wikiId, (partial) => {
    probe.updateAssembly(overlayId, partial);
  });
  probe.updateAssembly(overlayId, data);
  recordIntent("assemble", { title, source: wikiId });
}

// ── Catch mechanic — click a particle to freeze and inspect it ─────
const riverCanvas = $("river-canvas");
const _caughtHandles = new Map(); // overlayId → particle handle
let _lastCaughtNode = null;
let _lastCaughtOverlayId = null;

riverCanvas.addEventListener("click", (e) => {
  const rect = riverCanvas.getBoundingClientRect();
  const x = e.clientX - rect.left;
  const y = e.clientY - rect.top;

  // Check deferred bubbles first (they render on top)
  const dIdx = river.hitTestDeferred(x, y);
  if (dIdx >= 0) {
    const d = river.recallDeferred(dIdx);
    if (d) {
      _openRecalledOverlay(d, x, y);
      recordIntent("recall", { domain: d.domain, source: d.source });
    }
    return;
  }

  const hit = river.hitTest(x, y);
  if (!hit) return;
  recordIntent("catch", { domain: hit.domain, source: hit.source, ref: hit.ref });

  // Wiki nodes → assembly with resolved content
  if (hit.source && WIKI_SOURCES.has(hit.source) && hit.ref) {
    _assembleWiki(hit.ref, hit.source, hit.x, hit.y, hit);
    return;
  }

  // Generic nodes → simple event card (with meta details when available)
  const ts = performance.now();
  const events = [{ ts, domain: hit.domain || "unknown", source: hit.source, ref: hit.ref || "\u2014", meta: hit.meta }];
  const label = `Caught \u00b7 ${hit.domain || "particle"}`;
  const overlayId = probe.createOverlay({
    events, label, laneIndex: null, laneCount: 1,
    anchorX: hit.x, anchorY: hit.y,
    node: hit,
    onClose: (id) => { const h = _caughtHandles.get(id); if (h) { river.releaseParticle(h); _caughtHandles.delete(id); } if (id === _lastCaughtOverlayId) { _lastCaughtNode = null; _lastCaughtOverlayId = null; } },
    onDefer: (id) => { const h = _caughtHandles.get(id); if (h) { river.deferParticle(h); _caughtHandles.delete(id); recordIntent("defer", { domain: h.domain, source: h.source }); } if (id === _lastCaughtOverlayId) { _lastCaughtNode = null; _lastCaughtOverlayId = null; } },
  });
  if (overlayId != null) _caughtHandles.set(overlayId, hit);
  _lastCaughtNode = hit;
  _lastCaughtOverlayId = overlayId;
});

// ── Recall: re-open a deferred item as a probe overlay ─────────────
function _openRecalledOverlay(d, clickX, clickY) {
  const events = [{ ts: d.ts, domain: d.domain || "unknown", source: d.source, ref: d.ref || "\u2014" }];
  const label = `Recalled \u00b7 ${d.domain || "deferred"}`;

  probe.createOverlay({
    events, label,
    laneIndex: null, laneCount: 1,
    anchorX: clickX - 40, anchorY: clickY,
    onDefer: () => {
      river.deferData(d);
      setStatus("done", "re-deferred");
      setTimeout(() => setStatus("", "ready"), 2000);
    },
  });

  setStatus("done", "recalled");
  setTimeout(() => setStatus("", "ready"), 2000);
}

// ── Auto-start: prefer live Duerelay connection, fall back to demo ──
// Server-injected config (via nginx sub_filter) or URL params.
const _riverCfg = window.__RIVER_CONFIG ?? {};
const _autoSourceId  = _riverCfg.sourceId   || _duerelaySourceId;
const _autoEndpoint  = _riverCfg.endpointId || _params.get("endpoint_id");
const _autoKey       = _riverCfg.key        || _duerelayKey;

if ((_autoSourceId || _autoEndpoint) && _autoKey) {
  river.start(false);
  duerelay.start({ sourceId: _autoSourceId, endpointId: _autoEndpoint, key: _autoKey });
  startLive("duerelay · auto-connected");
} else {
  startDemo();
}
renderTrail();
setStatus("", "ready");

// ── Timebar — scrub mode ─────────────────────────────────────────
const tbTrack   = $("timebar-track");
const tbWindow  = $("timebar-window");
const tbCursor  = $("timebar-cursor");
const tbOldest  = $("timebar-oldest");
const tbCenter  = $("timebar-center");
const tbNewest  = $("timebar-newest");
const tbLive    = $("timebar-live");

// Time range state
const TB = {
  oldest: null,         // Date — earliest event in DB
  newest: null,         // Date — latest event in DB
  windowMs: 3600000,    // 1 hour default window
  centerMs: null,       // center of the scrub window (ms since epoch)
  totalMs: 0,           // newest - oldest in ms
};

const ZOOM_LEVELS = [300000, 900000, 1800000, 3600000, 10800000, 21600000, 43200000, 86400000, 604800000];
// 5m, 15m, 30m, 1h, 3h, 6h, 12h, 1d, 7d

function fmtShort(d) {
  if (!d) return "";
  const pad = (n) => String(n).padStart(2, "0");
  return `${pad(d.getUTCMonth()+1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

function fmtWindow(ms) {
  if (ms >= 86400000) return `${(ms / 86400000).toFixed(ms >= 172800000 ? 0 : 1)}d`;
  if (ms >= 3600000) return `${(ms / 3600000).toFixed(ms >= 7200000 ? 0 : 1)}h`;
  return `${Math.round(ms / 60000)}m`;
}

async function tbInit() {
  try {
    const range = await history.fetchRange();
    if (!range || !range.oldest || !range.newest) return;
    TB.oldest = new Date(range.oldest);
    TB.newest = new Date(range.newest);
    TB.totalMs = TB.newest.getTime() - TB.oldest.getTime();
    if (TB.totalMs <= 0) return;
    tbOldest.textContent = fmtShort(TB.oldest);
    tbNewest.textContent = fmtShort(TB.newest);
    TB.centerMs = TB.newest.getTime();
    tbRender();
    tbLive.classList.add("active");
  } catch { /* history API unavailable — timebar stays inert */ }
}

function tbRender() {
  if (!TB.totalMs) return;
  const halfW = TB.windowMs / 2;
  const wStart = (TB.centerMs - halfW - TB.oldest.getTime()) / TB.totalMs;
  const wEnd   = (TB.centerMs + halfW - TB.oldest.getTime()) / TB.totalMs;
  const cPos   = (TB.centerMs - TB.oldest.getTime()) / TB.totalMs;

  tbWindow.style.left  = `${Math.max(0, wStart * 100)}%`;
  tbWindow.style.width = `${Math.min(100, (wEnd - wStart) * 100)}%`;
  tbCursor.style.left  = `${Math.max(0, Math.min(100, cPos * 100))}%`;

  const cDate = new Date(TB.centerMs);
  const isLive = STATE.mode === "live" || STATE.mode === "demo";
  tbCenter.textContent = isLive ? `LIVE · ${fmtWindow(TB.windowMs)}` : `${fmtShort(cDate)} · ${fmtWindow(TB.windowMs)}`;
}

// Drag on track → enter scrub (must drag, not just click)
let _tbDragging = false;
let _tbDragMoved = false;
tbTrack.addEventListener("mousedown", (e) => {
  if (!TB.totalMs) return;
  _tbDragging = true;
  _tbDragMoved = false;
  e.preventDefault();
});
document.addEventListener("mousemove", (e) => {
  if (!_tbDragging) return;
  _tbDragMoved = true;
  const rect = tbTrack.getBoundingClientRect();
  const pct = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
  TB.centerMs = TB.oldest.getTime() + pct * TB.totalMs;
  tbRender();
});
document.addEventListener("mouseup", () => {
  if (!_tbDragging) return;
  const didDrag = _tbDragMoved;
  _tbDragging = false;
  _tbDragMoved = false;
  if (didDrag) enterScrub();
});

// Mouse wheel on timebar → zoom (only in scrub mode)
$("timebar").addEventListener("wheel", (e) => {
  if (STATE.mode !== "scrub") return; // don't hijack scroll in live mode
  e.preventDefault();
  const idx = ZOOM_LEVELS.indexOf(TB.windowMs);
  if (e.deltaY > 0 && idx < ZOOM_LEVELS.length - 1) TB.windowMs = ZOOM_LEVELS[idx + 1];
  else if (e.deltaY < 0 && idx > 0) TB.windowMs = ZOOM_LEVELS[idx - 1];
  else if (idx === -1) {
    TB.windowMs = ZOOM_LEVELS.reduce((a, b) => Math.abs(b - TB.windowMs) < Math.abs(a - TB.windowMs) ? b : a);
  }
  tbRender();
  loadScrubWindow();
}, { passive: false });

// LIVE button → snap back
tbLive.addEventListener("click", () => {
  if (STATE.mode === "scrub") exitScrub();
});

async function enterScrub() {
  if (STATE.mode === "scrub") { tbRender(); loadScrubWindow(); return; }
  // Disconnect live source
  duerelay.stop();
  demo.stop();
  history.stop();
  river.clearStrands();

  STATE.mode = "scrub";
  topbarMode.className = "topbar-badge";
  topbarMode.textContent = "SCRUB";
  topbarInfo.textContent = "historical replay";
  tbLive.classList.remove("active");
  tbLive.classList.add("scrubbing");
  tbLive.textContent = "LIVE";
  tbRender();
  river.start(false);
  await loadScrubWindow();
}

async function loadScrubWindow() {
  const halfW = TB.windowMs / 2;
  const from = new Date(TB.centerMs - halfW).toISOString();
  const to   = new Date(TB.centerMs + halfW).toISOString();
  setStatus("", `loading ${fmtWindow(TB.windowMs)} window…`);
  history.stop(); // stop any in-flight replay, but keep strands intact
  const events = await history.fetchHistory(from, to, { limit: 2000 });
  history.replay(events, () => {
    setStatus("done", `replayed ${events.length} events`);
    setTimeout(() => setStatus("", "ready"), 3000);
  });
  tbRender();
}

function exitScrub() {
  history.stop();
  STATE.mode = "live";
  tbLive.classList.remove("scrubbing");
  tbLive.classList.add("active");
  tbLive.textContent = "LIVE";

  // Reconnect live source
  if ((_autoSourceId || _autoEndpoint) && _autoKey) {
    river.start(false);
    duerelay.start({ sourceId: _autoSourceId, endpointId: _autoEndpoint, key: _autoKey });
    startLive("duerelay · auto-connected");
  } else {
    startDemo();
  }

  // Refresh range and snap to end
  tbInit();
}

// Refresh timebar range periodically (picks up new data)
tbInit();
setInterval(async () => {
  if (STATE.mode !== "scrub") {
    try {
      const range = await history.fetchRange();
      if (range?.newest && TB.oldest) {
        TB.newest = new Date(range.newest);
        TB.totalMs = TB.newest.getTime() - TB.oldest.getTime();
        TB.centerMs = TB.newest.getTime();
        tbNewest.textContent = fmtShort(TB.newest);
        tbRender();
      }
    } catch { /* ignore */ }
  }
}, 30000);
