// app.js — River application. Empty surface that comes alive when data flows.

import * as river from "./river.js";
import * as probe from "./probe.js";
import * as source from "./source.js";

// ── State ──────────────────────────────────────────────────────────
const STATE = {
  mode: "idle",       // idle | demo | live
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

// ── Send intent ────────────────────────────────────────────────────
function sendIntent() {
  const msg = chatInput.value.trim();
  if (!msg) return;

  const cmd = msg.toLowerCase().replace(/^\//, "").trim();
  if (cmd === "clear" || cmd === "dismiss") {
    chatInput.value = "";
    probe.clearOverlays();
    setStatus("done", "cleared");
    setTimeout(() => setStatus("", "ready"), 2000);
    return;
  }

  if (cmd === "demo") {
    chatInput.value = "";
    if (STATE.mode !== "demo") startDemo();
    return;
  }

  const probed = tryProbe(msg);
  if (probed) { chatInput.value = ""; return; }

  // No AI wired yet — echo intent
  setStatus("", "no AI connected — probe the river directly");
  chatInput.value = "";
  setTimeout(() => setStatus("", "ready"), 3000);
}

sendBtn.addEventListener("click", sendIntent);
chatInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); sendIntent(); }
});

// ── Catch mechanic — click a particle to freeze and inspect it ─────
const riverCanvas = $("river-canvas");
const _caughtHandles = new Map(); // overlayId → particle handle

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

  // Build a single-event overlay anchored to the caught particle
  const ts = performance.now();
  const events = [{ ts, domain: hit.domain || "unknown", source: hit.source, ref: hit.ref || "\u2014" }];
  const label = `Caught \u00b7 ${hit.domain || "particle"}`;

  const overlayId = probe.createOverlay({
    events, label,
    laneIndex: null, laneCount: 1,
    anchorX: hit.x, anchorY: hit.y,
    onClose: (id) => {
      const handle = _caughtHandles.get(id);
      if (handle) { river.releaseParticle(handle); _caughtHandles.delete(id); }
    },
    onDefer: (id) => {
      const handle = _caughtHandles.get(id);
      if (handle) {
        river.deferParticle(handle);
        _caughtHandles.delete(id);
        recordIntent("defer", { domain: handle.domain, source: handle.source });
        setStatus("done", "deferred");
        setTimeout(() => setStatus("", "ready"), 2000);
      }
    },
  });

  if (overlayId != null) {
    _caughtHandles.set(overlayId, hit);
    recordIntent("catch", { domain: hit.domain, source: hit.source, ref: hit.ref });
  }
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

// ── Auto-start demo ────────────────────────────────────────────────
// River starts in demo mode immediately so the surface is alive.
// When a real source connects via source.connectSSE/WS, switch to live.
startDemo();
renderTrail();
setStatus("", "ready");
