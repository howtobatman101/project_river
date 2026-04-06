// probe.js — DOM overlay system for River. Self-assembles representation based on data.
import * as drill from "./drill.js";
let _container = null;
let _idSeq = 0;
const _overlays = new Map();
function init(container) { _container = container; }

function _escHtml(s) { return String(s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;"); }
function _fmtTime(ts) { const d = new Date(ts); return [d.getHours(),d.getMinutes(),d.getSeconds()].map(n=>String(n).padStart(2,"0")).join(":"); }
function _assembleEmpty() { return `<div class="probe-empty">No events in this window</div>`; }

function _assembleCards(events) {
  return events.map(e => {
    let html = `<div class="probe-card"><span class="probe-card-time">${_fmtTime(e.ts)}</span>
    <div class="probe-card-domain">${_escHtml(e.domain)}</div>
    <div class="probe-card-ref">${_escHtml(e.ref ?? "—")}</div>`;
    if (e.meta && typeof e.meta === "object") {
      html += `<div class="probe-card-meta">`;
      for (const [k, v] of Object.entries(e.meta)) { if (v != null) html += `<div class="probe-meta-row"><span class="probe-meta-key">${_escHtml(k)}</span><span class="probe-meta-val">${_escHtml(String(v))}</span></div>`; }
      html += `</div>`;
    }
    return html + `</div>`;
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
  const rate = total > 1 ? ((total / ((events[total-1].ts - events[0].ts) / 1000)) || 0).toFixed(1) : "—";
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

function _isDeliveryNode(domain) {
  if (!domain) return false;
  const d = domain.toLowerCase();
  return d.includes("delivery") || d.includes("ingest") || d.includes("retry") ||
         (d.includes("failed") && !d.includes("incident"));
}

function _isIncidentNode(domain) {
  if (!domain) return false;
  const d = domain.toLowerCase();
  return d.includes("incident") || d.includes("circuit");
}

function _assembleDeliveryDetail(node) {
  const d = (node.data?.domain || node.domain || "").toLowerCase();
  const meta = node.data?.meta || node.meta || {};
  if (!Object.keys(meta).length && !d) return null;

  let terminal = "succeeded";
  if (d.includes("ingest")) terminal = null;
  else if (d.includes("retry")) terminal = "attempted";
  else if (d.includes("failed")) terminal = "failed";

  const base = ["ingested", "queued", "attempted"];
  const allSteps = terminal && !base.includes(terminal) ? [...base, terminal] : [...base];
  if (terminal && base.includes(terminal)) allSteps.length = allSteps.indexOf(terminal) + 1;
  const activeUpTo = !terminal ? 0 : terminal === "attempted" ? allSteps.indexOf("attempted") : allSteps.length - 1;

  let html = `<div class="probe-status-chain">`;
  for (let i = 0; i < allSteps.length; i++) {
    const s = allSteps[i], active = i <= activeUpTo;
    html += `<span class="${active ? `probe-status-step active step-${s}` : "probe-status-step"}">${s}</span>`;
    if (i < allSteps.length - 1) html += `<span class="probe-status-sep">\u2192</span>`;
  }
  html += `</div>`;

  const ref = node.data?.ref || node.ref, source = node.data?.source || node.source;
  const rows = [];
  if (ref != null) rows.push(["ref", _escHtml(ref)]);
  if (source != null) rows.push(["source", _escHtml(source)]);
  if (meta.http_status != null) rows.push(["http", _escHtml(meta.http_status)]);
  const att = meta.attempt_no ?? meta.attempt;
  if (att != null) { const max = meta.max_attempts ?? meta.attempt_max; rows.push(["attempt", max != null ? `${att}/${max}` : `${att}`]); }
  if (meta.latency_ms != null) rows.push(["latency", `${meta.latency_ms}ms`]);
  else if (meta.total_ms != null) rows.push(["latency", `${meta.total_ms}ms`]);
  if (meta.endpoint != null) rows.push(["endpoint", _escHtml(meta.endpoint)]);

  if (rows.length) html += rows.map(([k, v]) =>
    `<div class="probe-detail-row"><span class="probe-detail-key">${k}</span><span class="probe-detail-val">${v}</span></div>`).join("");
  if (meta.payload_preview) html += `<div class="probe-payload">${_escHtml(String(meta.payload_preview).slice(0, 120))}</div>`;
  return html;
}

function _assembleIncidentDetail(node) {
  const d = (node.data?.domain || node.domain || "").toLowerCase();
  const meta = node.data?.meta || node.meta || {};
  const steps = ["opened", "tripped", "reset", "resolved"];
  let activeUpTo = d.includes("resolved") ? 3 : d.includes("reset") ? 2 : d.includes("tripped") ? 1 : 0;

  let html = `<div class="probe-status-chain">`;
  for (let i = 0; i < steps.length; i++) {
    const s = steps[i], active = i <= activeUpTo;
    html += `<span class="${active ? `probe-incident-step active step-${s}` : "probe-incident-step"}">${s}</span>`;
    if (i < steps.length - 1) html += `<span class="probe-status-sep">\u2192</span>`;
  }
  html += `</div>`;
  const ref = node.data?.ref || node.ref, source = node.data?.source || node.source;
  const rows = [];
  if (ref != null) rows.push(["endpoint", _escHtml(ref)]);
  if (source != null) rows.push(["source", _escHtml(source)]);
  if (meta.severity != null) rows.push(["severity", meta.severity]);
  if (meta.reason != null) rows.push(["reason", _escHtml(meta.reason)]);
  if (meta.health != null) rows.push(["health", meta.health]);
  if (meta.duration_s != null) rows.push(["duration", `${meta.duration_s}s`]);
  if (meta.affected != null) rows.push(["affected", _escHtml(meta.affected)]);
  if (rows.length) html += rows.map(([k, v]) => {
    const cls = (k === "severity" || k === "health") ? (v === "critical" ? " severity-critical" : " severity-warn") : "";
    return `<div class="probe-detail-row"><span class="probe-detail-key">${k}</span><span class="probe-detail-val${cls}">${v}</span></div>`;
  }).join("");
  return html;
}

function _assemble(events, node) {
  const dom = node?.data?.domain || node?.domain;
  if (node && _isIncidentNode(dom)) {
    const detail = _assembleIncidentDetail(node);
    if (detail) return detail;
  }
  if (node && _isDeliveryNode(dom)) {
    const detail = _assembleDeliveryDetail(node);
    if (detail) return detail;
  }
  if (!events.length) return _assembleEmpty();
  if (events.length <= 5) return _assembleCards(events);
  return _assembleSummary(events);
}

// ── Overlay lifecycle ──────────────────────────────────────────────────────

function createOverlay(opts) {
  if (!_container) return null;
  const { events, label, laneIndex, laneCount, anchorX, anchorY, onClose, onDefer, node } = opts;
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
  <div class="probe-body">${_assemble(events, node)}</div>`;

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
  drill.wire(el, events);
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

function appendToOverlay(id, html) {
  const body = _overlays.get(id)?.el?.querySelector(".probe-body");
  if (!body) return;
  const div = document.createElement("div");
  div.className = "probe-chat-response";
  div.innerHTML = html;
  body.appendChild(div);
}

export { init, createOverlay, createAssembly, updateAssembly, removeOverlay, clearOverlays, appendToOverlay };
