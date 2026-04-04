// probe.js — DOM overlay system for River. Self-assembles representation based on data.
//
// Overlays materialize on the canvas surface, positioned by lane.
// The shape of the output is determined by the data, not configured.

let _container = null;
let _idSeq = 0;
const _overlays = new Map();

function init(container) { _container = container; }

// ── Self-assembly: choose representation based on event count ───────────────

function _escHtml(s) { return String(s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;"); }

function _fmtTime(ts) {
  const d = new Date(ts);
  const h = String(d.getHours()).padStart(2, "0");
  const m = String(d.getMinutes()).padStart(2, "0");
  const s = String(d.getSeconds()).padStart(2, "0");
  return `${h}:${m}:${s}`;
}

function _assembleEmpty() {
  return `<div class="probe-empty">No events in this window</div>`;
}

function _assembleCards(events) {
  return events.map(e => `<div class="probe-card">
    <span class="probe-card-time">${_fmtTime(e.ts)}</span>
    <div class="probe-card-domain">${_escHtml(e.domain)}</div>
    <div class="probe-card-ref">${_escHtml(e.ref ?? "—")}</div>
  </div>`).join("");
}

function _assembleSummary(events) {
  const byDomain = {};
  let successes = 0, failures = 0;
  for (const e of events) {
    byDomain[e.domain] = (byDomain[e.domain] ?? 0) + 1;
    if (e.domain.includes("complete") || e.domain.includes("ingest")) successes++;
    if (e.domain.includes("failed") || e.domain.includes("anomaly")) failures++;
  }
  const span = events.length > 1
    ? `${_fmtTime(events[0].ts)} — ${_fmtTime(events[events.length - 1].ts)}`
    : _fmtTime(events[0].ts);
  const total = events.length;
  const rate = events.length > 1
    ? ((events.length / ((events[events.length-1].ts - events[0].ts) / 1000)) || 0).toFixed(1)
    : "—";

  let html = `<div class="probe-stat-row"><span class="probe-stat-label">Events</span><span class="probe-stat-value">${total}</span></div>`;
  html += `<div class="probe-stat-row"><span class="probe-stat-label">Window</span><span class="probe-stat-value">${span}</span></div>`;
  html += `<div class="probe-stat-row"><span class="probe-stat-label">Rate</span><span class="probe-stat-value">${rate}/s</span></div>`;
  if (successes > 0) html += `<div class="probe-stat-row"><span class="probe-stat-label">Success</span><span class="probe-stat-value success">${successes}</span></div>`;
  if (failures > 0) html += `<div class="probe-stat-row"><span class="probe-stat-label">Failed</span><span class="probe-stat-value fail">${failures}</span></div>`;

  // Top domains
  const sorted = Object.entries(byDomain).sort((a, b) => b[1] - a[1]).slice(0, 4);
  for (const [domain, count] of sorted) {
    html += `<div class="probe-stat-row"><span class="probe-stat-label">${_escHtml(domain)}</span><span class="probe-stat-value">${count}</span></div>`;
  }
  return html;
}

function _assemble(events) {
  if (!events.length) return _assembleEmpty();
  if (events.length <= 5) return _assembleCards(events);
  return _assembleSummary(events);
}

// ── Overlay lifecycle ──────────────────────────────────────────────────────

function createOverlay(opts) {
  if (!_container) return null;
  const { events, label, laneIndex, laneCount, anchorX, anchorY, onClose, onDefer } = opts;
  const id = ++_idSeq;

  const el = document.createElement("div");
  el.className = "probe-overlay";
  el.dataset.probeId = id;

  // Position: anchor point (caught particle) or lane-based fallback
  const containerRect = _container.getBoundingClientRect();
  let xPos, yPos;
  if (anchorX != null && anchorY != null) {
    // Place overlay to the right of the particle, clamped to container
    xPos = Math.min(anchorX + 20, containerRect.width - 260);
    yPos = Math.max(10, Math.min(anchorY - 30, containerRect.height - 120));
  } else {
    xPos = Math.max(20, containerRect.width * 0.6);
    yPos = 20;
    if (laneIndex != null && laneCount > 0) {
      const bandH = containerRect.height / laneCount;
      yPos = laneIndex * bandH + bandH * 0.15;
    }
  }
  el.style.left = `${xPos}px`;
  el.style.top = `${yPos}px`;

  const headerText = _escHtml(label || "Probe");
  const deferBtn = onDefer ? `<button class="probe-defer" data-probe-id="${id}" title="Defer">\u2192</button>` : "";
  el.innerHTML = `<div class="probe-header">
    <span>${headerText}</span>
    <span class="probe-actions">${deferBtn}<button class="probe-close" data-probe-id="${id}">&times;</button></span>
  </div>
  <div class="probe-body">${_assemble(events)}</div>`;

  el.querySelector(".probe-close").addEventListener("click", () => removeOverlay(id));
  const deferEl = el.querySelector(".probe-defer");
  if (deferEl) deferEl.addEventListener("click", () => {
    if (onDefer) onDefer(id);
    // Remove overlay without triggering onClose (defer handles the particle)
    const entry = _overlays.get(id);
    if (entry) {
      const el2 = entry.el ?? entry;
      el2.style.opacity = "0"; el2.style.transition = "opacity 0.2s";
      setTimeout(() => { el2.remove(); _overlays.delete(id); }, 200);
    }
  });
  _container.appendChild(el);
  _overlays.set(id, { el, onClose });
  return id;
}

function removeOverlay(id) {
  const entry = _overlays.get(id);
  if (!entry) return;
  const el = entry.el ?? entry; // backwards compat
  if (entry.onClose) entry.onClose(id);
  el.style.opacity = "0";
  el.style.transition = "opacity 0.2s";
  setTimeout(() => { el.remove(); _overlays.delete(id); }, 200);
}

function clearOverlays() {
  for (const id of [..._overlays.keys()]) removeOverlay(id);
}

export { init, createOverlay, removeOverlay, clearOverlays };
