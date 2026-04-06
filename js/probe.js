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
  return events.map(e => {
    let html = `<div class="probe-card">
    <span class="probe-card-time">${_fmtTime(e.ts)}</span>
    <div class="probe-card-domain">${_escHtml(e.domain)}</div>
    <div class="probe-card-ref">${_escHtml(e.ref ?? "—")}</div>`;
    if (e.meta && typeof e.meta === "object") {
      html += `<div class="probe-card-meta">`;
      for (const [k, v] of Object.entries(e.meta)) {
        if (v == null) continue;
        html += `<div class="probe-meta-row"><span class="probe-meta-key">${_escHtml(k)}</span><span class="probe-meta-val">${_escHtml(String(v))}</span></div>`;
      }
      html += `</div>`;
    }
    html += `</div>`;
    return html;
  }).join("");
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

// ── Assembly overlay — rich resolved content ──────────────────────────────

function _assembleRich(data) {
  if (!data.extract && !data.thumbnail && !data.related?.length) {
    return `<div class="assembly-empty">nothing found</div>`;
  }
  let html = "";
  if (data.source) {
    html += `<div class="assembly-source">${_escHtml(data.source)}</div>`;
  }
  html += `<div class="assembly-hero">`;
  if (data.thumbnail) {
    html += `<img class="assembly-thumb" src="${_escHtml(data.thumbnail)}" alt="" />`;
  }
  html += `<div class="assembly-text">`;
  if (data.description) {
    html += `<div class="assembly-desc">${_escHtml(data.description)}</div>`;
  }
  if (data.extract) {
    html += `<div class="assembly-extract">${_escHtml(data.extract)}</div>`;
  }
  html += `</div></div>`;

  if (data.related?.length) {
    html += `<div class="assembly-related"><div class="assembly-related-header">Related</div>`;
    for (const r of data.related) {
      html += `<div class="assembly-related-item" data-title="${_escHtml(r.title)}">`;
      if (r.thumbnail) html += `<img class="assembly-related-thumb" src="${_escHtml(r.thumbnail)}" />`;
      html += `<div class="assembly-related-text"><span class="assembly-related-name">${_escHtml(r.title)}</span>`;
      if (r.description) html += `<span class="assembly-related-desc">${_escHtml(r.description)}</span>`;
      html += `</div></div>`;
    }
    html += `</div>`;
  }
  return html;
}

function createAssembly(opts) {
  if (!_container) return null;
  const { title, anchorX, anchorY, onClose, onDefer, onRelated } = opts;
  const id = ++_idSeq;

  const el = document.createElement("div");
  el.className = "probe-overlay assembly";
  el.dataset.probeId = id;

  const containerRect = _container.getBoundingClientRect();
  const xPos = anchorX != null ? Math.min(anchorX + 20, containerRect.width - 400) : Math.max(20, containerRect.width * 0.3);
  const yPos = anchorY != null ? Math.max(10, Math.min(anchorY - 30, containerRect.height - 200)) : 40;
  el.style.left = `${xPos}px`;
  el.style.top = `${yPos}px`;

  const deferBtn = onDefer ? `<button class="probe-defer" data-probe-id="${id}" title="Defer">\u2192</button>` : "";
  el.innerHTML = `<div class="probe-header">
    <span>Assembling \u00b7 ${_escHtml(title)}</span>
    <span class="probe-actions">${deferBtn}<button class="probe-close" data-probe-id="${id}">&times;</button></span>
  </div>
  <div class="probe-body assembly-body"><div class="assembly-loading">reaching in\u2026</div></div>`;

  el.querySelector(".probe-close").addEventListener("click", () => removeOverlay(id));
  const deferEl = el.querySelector(".probe-defer");
  if (deferEl) deferEl.addEventListener("click", () => {
    if (onDefer) onDefer(id);
    const entry = _overlays.get(id);
    if (entry) { entry.el.style.opacity = "0"; entry.el.style.transition = "opacity 0.2s"; setTimeout(() => { entry.el.remove(); _overlays.delete(id); }, 200); }
  });

  _container.appendChild(el);
  _overlays.set(id, { el, onClose, onRelated });
  return id;
}

function updateAssembly(id, data) {
  const entry = _overlays.get(id);
  if (!entry) return;
  const body = entry.el.querySelector(".assembly-body");
  if (!body) return;
  body.innerHTML = _assembleRich(data);
  // Update header
  const hdr = entry.el.querySelector(".probe-header span");
  if (hdr) hdr.textContent = data.title || "Assembled";
  // Wire related clicks
  if (entry.onRelated) {
    body.querySelectorAll(".assembly-related-item").forEach(item => {
      item.addEventListener("click", () => entry.onRelated(item.dataset.title));
    });
  }
}

// ── Standard overlay lifecycle ────────────────────────────────────────────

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

export { init, createOverlay, createAssembly, updateAssembly, removeOverlay, clearOverlays };
