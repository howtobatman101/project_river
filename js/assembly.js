// assembly.js — Self-assembling data panels on the River canvas.
//
// Multiple named assemblies can coexist. Each auto-gets a short name.
// Pinned assemblies survive new queries. /clearall wipes everything.
// Left/right layout: list on left, fractal drill on right.
// Responsive: collapses to single panel below 900px.

import * as gateway from "./gateway.js";
import { generateName } from "./intent.js";

// ── State ───────────────────────────────────────────────────────────

const _assemblies = new Map();  // name → { el, type, data, pinned, drillStack }
let _container = null;          // .river-wrap
let _metricsCanvas = null;      // overlay canvas for charts
let _metricsCtx = null;

// ── Init ────────────────────────────────────────────────────────────

function init(container) {
  _container = container;

  // Metrics canvas — sits between grid-bg and river-canvas
  _metricsCanvas = document.createElement("canvas");
  _metricsCanvas.className = "metrics-canvas";
  _metricsCanvas.style.cssText = "position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:1;";
  _container.insertBefore(_metricsCanvas, _container.firstChild);
  _metricsCtx = _metricsCanvas.getContext("2d");

  // Keep metrics canvas sized
  const ro = new ResizeObserver(() => _resizeMetrics());
  ro.observe(_container);
  _resizeMetrics();
}

function _resizeMetrics() {
  if (!_metricsCanvas || !_container) return;
  const rect = _container.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  _metricsCanvas.width = rect.width * dpr;
  _metricsCanvas.height = rect.height * dpr;
  _metricsCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

// ── Helpers ─────────────────────────────────────────────────────────

function _esc(s) { return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"); }

function _fmtTime(iso) {
  if (!iso) return "";
  const d = iso instanceof Date ? iso : new Date(iso);
  return [d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds()]
    .map(n => String(n).padStart(2, "0")).join(":");
}

function _fmtTs(iso) {
  if (!iso) return "";
  return iso.replace("T", " ").slice(0, 19);
}

function _tick() { return new Promise(r => requestAnimationFrame(r)); }

function _isNarrow() { return window.innerWidth < 900; }

// ── Assembly lifecycle ──────────────────────────────────────────────

function _createAssemblyEl(name, title, side) {
  const el = document.createElement("div");
  el.className = `assembly-panel assembly-${side}`;
  el.dataset.assemblyName = name;
  el.innerHTML = `
    <div class="assembly-header">
      <span class="assembly-title"><span class="assembly-name">${_esc(name)}</span> ${_esc(title)}</span>
      <span class="assembly-actions">
        <button class="assembly-pin" title="Pin">&#x25C7;</button>
        <button class="assembly-close" title="Close">&times;</button>
      </span>
    </div>
    <div class="assembly-left-body assembly-body"></div>
    <div class="assembly-right-body assembly-body" style="display:none"></div>`;

  el.querySelector(".assembly-close").addEventListener("click", () => clearOne(name));
  el.querySelector(".assembly-pin").addEventListener("click", () => togglePin(name));

  _container.appendChild(el);

  // Animate in
  requestAnimationFrame(() => el.classList.add("active"));

  return el;
}

function _positionPanels() {
  const narrow = _isNarrow();
  const panels = [..._assemblies.values()].map(a => a.el);
  const count = panels.length;
  if (!count) return;

  // Stack assemblies left-to-right, each gets a share of the width
  const containerW = _container.getBoundingClientRect().width;
  const maxPanelW = narrow ? containerW : Math.min(420, containerW / count);

  panels.forEach((el, i) => {
    el.style.width = `${maxPanelW}px`;
    el.style.left = narrow ? "0" : `${i * maxPanelW}px`;
    if (narrow && i > 0) el.style.display = "none"; // stack only first on narrow
  });
}

function _clearUnpinned() {
  for (const [name, a] of _assemblies) {
    if (!a.pinned) {
      a.el.classList.remove("active");
      setTimeout(() => a.el.remove(), 200);
      _assemblies.delete(name);
    }
  }
}

function clearAll() {
  for (const [name, a] of _assemblies) {
    a.el.classList.remove("active");
    setTimeout(() => a.el.remove(), 200);
  }
  _assemblies.clear();
  _clearMetrics();
}

function clearOne(name) {
  const a = _assemblies.get(name);
  if (!a) return false;
  a.el.classList.remove("active");
  setTimeout(() => a.el.remove(), 200);
  _assemblies.delete(name);
  _positionPanels();
  return true;
}

function togglePin(name) {
  const a = _assemblies.get(name);
  if (!a) return;
  a.pinned = !a.pinned;
  const btn = a.el.querySelector(".assembly-pin");
  btn.textContent = a.pinned ? "\u25C6" : "\u25C7";  // filled vs outline diamond
  btn.title = a.pinned ? "Unpin" : "Pin";
  a.el.classList.toggle("pinned", a.pinned);
}

function getAssembly(name) {
  return _assemblies.get(name) || null;
}

function listAssemblies() {
  return [..._assemblies.entries()].map(([name, a]) => ({
    name, type: a.type, pinned: a.pinned,
  }));
}

// ── Assembly creation (shared) ──────────────────────────────────────

function _newAssembly(title, type) {
  _clearUnpinned();
  const name = generateName();
  const el = _createAssemblyEl(name, title, "left");
  const a = { el, type, name, pinned: false, data: null, drillStack: [] };
  _assemblies.set(name, a);
  _positionPanels();
  return a;
}

function _leftBody(a) { return a.el.querySelector(".assembly-left-body"); }
function _rightBody(a) { return a.el.querySelector(".assembly-right-body"); }

function _showRight(a) {
  const rb = _rightBody(a);
  rb.style.display = "";
  a.el.classList.add("has-right");
}

function _hideRight(a) {
  const rb = _rightBody(a);
  rb.style.display = "none";
  rb.innerHTML = "";
  a.el.classList.remove("has-right");
  a.drillStack = [];
}

function _pushDrill(a) {
  a.drillStack.push(_rightBody(a).innerHTML);
}

function _popDrill(a) {
  if (!a.drillStack.length) { _hideRight(a); return; }
  _rightBody(a).innerHTML = a.drillStack.pop();
  _wireBackBtn(a);
}

function _wireBackBtn(a) {
  const back = _rightBody(a).querySelector(".drill-back");
  if (back) back.addEventListener("click", () => _popDrill(a));
}

// ── Row renderers ───────────────────────────────────────────────────

function _statusDot(status) {
  const colors = {
    delivered: "#22c55e", succeeded: "#22c55e", success: "#22c55e",
    failed: "#ff3c6e", error: "#ff3c6e", dead: "#ff3c6e",
    retrying: "#b07d2a", pending: "#b07d2a", in_progress: "#b07d2a",
  };
  const c = colors[(status || "").toLowerCase()] || "#4A5E84";
  return `<span class="status-indicator" style="background:${c}"></span>`;
}

function _renderEventRow(evt) {
  const id = evt.event_id || evt.id || "";
  const status = evt.last_outcome || evt.status || "";
  const time = _fmtTime(evt.received_at);
  const src = evt.source_name || evt.source_id || "";
  const ep = evt.endpoint_name || "";
  return `<div class="assembly-row drill-clickable" data-event-id="${_esc(id)}">
    ${_statusDot(status)}
    <span class="ar-time">${time}</span>
    <span class="ar-id">${_esc(id.slice(0, 8))}</span>
    <span class="ar-source">${_esc(src)}</span>
    <span class="ar-ep">${_esc(ep)}</span>
    <span class="ar-status">${_esc(status)}</span>
  </div>`;
}

function _renderEndpointRow(ep) {
  const enabled = ep.is_enabled !== false;
  return `<div class="assembly-row drill-clickable" data-endpoint-id="${_esc(ep.endpoint_id || ep.id || "")}">
    ${_statusDot(enabled ? "delivered" : "pending")}
    <span class="ar-name">${_esc(ep.name || ep.endpoint_id || "")}</span>
    <span class="ar-url">${_esc((ep.target_url || "").slice(0, 40))}</span>
    <span class="ar-env">${_esc(ep.environment || "")}</span>
  </div>`;
}

function _renderSourceRow(src) {
  return `<div class="assembly-row drill-clickable" data-source-id="${_esc(src.source_id || src.id || "")}">
    ${_statusDot(src.is_enabled ? "delivered" : "pending")}
    <span class="ar-name">${_esc(src.display_name || src.name || "")}</span>
    <span class="ar-type">${_esc(src.source_type || "")}</span>
    <span class="ar-provider">${_esc(src.provider || "")}</span>
  </div>`;
}

function _renderIncidentRow(inc) {
  const sev = inc.severity === "critical" ? "accent2" : "warn";
  return `<div class="assembly-row drill-clickable" data-incident-id="${_esc(inc.incident_id || inc.id || "")}">
    <span class="status-indicator" style="background:var(--${sev})"></span>
    <span class="ar-time">${_fmtTime(inc.opened_at)}</span>
    <span class="ar-title">${_esc(inc.title || "Incident")}</span>
    <span class="ar-status">${_esc(inc.status || "")}</span>
  </div>`;
}

function _renderAuditRow(entry) {
  return `<div class="assembly-row">
    <span class="ar-time">${_fmtTime(entry.timestamp || entry.created_at)}</span>
    <span class="ar-action">${_esc(entry.action || "")}</span>
    <span class="ar-actor">${_esc(entry.actor || "")}</span>
    <span class="ar-resource">${_esc(entry.resource_type || "")}</span>
  </div>`;
}

// ── Detail renderers (right panel) ──────────────────────────────────

function _renderEventDetail(data) {
  let html = `<div class="drill-back">\u2190 back</div>`;

  // Status chain
  if (data.attempts?.length) {
    html += `<div class="drill-section-label">Delivery attempts</div>`;
    html += `<div class="probe-status-chain">`;
    for (let i = 0; i < data.attempts.length; i++) {
      const a = data.attempts[i];
      const ok = ["delivered", "succeeded", "success"].includes(a.outcome);
      const cls = ok ? "probe-status-step active step-succeeded" : "probe-status-step active step-failed";
      html += `<span class="${cls}">#${a.attempt_no} ${a.http_status || ""}</span>`;
      if (i < data.attempts.length - 1) html += `<span class="probe-status-sep">\u2192</span>`;
    }
    html += `</div>`;

    for (const a of data.attempts) {
      const ok = ["delivered", "succeeded", "success"].includes(a.outcome);
      const latency = a.latency_ms || (a.started_at && a.finished_at
        ? Math.round(new Date(a.finished_at) - new Date(a.started_at)) : null);
      html += `<div class="drill-attempt ${ok ? "ok" : "err"}">`;
      html += `<span class="drill-attempt-num">#${a.attempt_no}</span>`;
      html += `<span class="drill-attempt-status">${a.http_status ?? "\u2014"}</span>`;
      if (latency != null) html += `<span class="drill-attempt-latency">${latency}ms</span>`;
      if (a.error_message) html += `<span class="drill-attempt-error">${_esc(a.error_message)}</span>`;
      html += `</div>`;
    }
  }

  // Metadata
  const rows = [];
  if (data.event_id) rows.push(["event_id", data.event_id]);
  if (data.source_name) rows.push(["source", data.source_name]);
  if (data.endpoint_name) rows.push(["endpoint", data.endpoint_name]);
  if (data.endpoint_url) rows.push(["url", data.endpoint_url]);
  if (data.verify_status) rows.push(["verify", data.verify_status]);
  if (data.idempotency_key) rows.push(["idemp. key", data.idempotency_key]);
  if (data.reject_count > 0) rows.push(["duplicates rejected", data.reject_count]);
  if (data.received_at) rows.push(["received", _fmtTs(data.received_at)]);
  if (data.http_method) rows.push(["method", data.http_method]);
  if (data.path) rows.push(["path", data.path]);

  if (rows.length) {
    html += `<div class="drill-section-label">Metadata</div>`;
    html += rows.map(([k, v]) =>
      `<div class="probe-detail-row"><span class="probe-detail-key">${_esc(k)}</span><span class="probe-detail-val">${_esc(String(v))}</span></div>`
    ).join("");
  }

  // Payload
  const payload = data.payload_json || data.payload_raw;
  if (payload) {
    html += `<div class="drill-section-label">Payload</div>`;
    const text = typeof payload === "string" ? payload : JSON.stringify(payload, null, 2);
    html += `<div class="probe-payload assembly-payload">${_esc(text.slice(0, 800))}</div>`;
  }

  // Linked incident
  if (data.incident) {
    const sev = data.incident.severity === "critical" ? "severity-critical" : "severity-warn";
    html += `<div class="drill-section-label">Linked incident</div>`;
    html += `<div class="probe-detail-row"><span class="probe-detail-key">${_esc(data.incident.title || "incident")}</span><span class="probe-detail-val ${sev}">${data.incident.status}</span></div>`;
  }

  return html;
}

function _renderEndpointDetail(ep, deliveries) {
  let html = `<div class="drill-back">\u2190 back</div>`;

  const rows = [];
  if (ep.endpoint_id || ep.id) rows.push(["id", ep.endpoint_id || ep.id]);
  if (ep.name) rows.push(["name", ep.name]);
  if (ep.target_url) rows.push(["url", ep.target_url]);
  rows.push(["enabled", ep.is_enabled !== false ? "yes" : "no"]);
  if (ep.environment) rows.push(["env", ep.environment]);
  if (ep.mode) rows.push(["mode", ep.mode]);
  if (ep.auth_method) rows.push(["auth", ep.auth_method]);

  html += `<div class="drill-section-label">Endpoint</div>`;
  html += rows.map(([k, v]) =>
    `<div class="probe-detail-row"><span class="probe-detail-key">${_esc(k)}</span><span class="probe-detail-val">${_esc(String(v))}</span></div>`
  ).join("");

  // Recent deliveries
  const attempts = deliveries?.deliveries || deliveries?.attempts || deliveries || [];
  if (Array.isArray(attempts) && attempts.length) {
    html += `<div class="drill-section-label">Recent deliveries (${attempts.length})</div>`;
    for (const a of attempts.slice(0, 15)) {
      const ok = ["delivered", "succeeded", "success"].includes(a.outcome || a.status);
      html += `<div class="drill-attempt ${ok ? "ok" : "err"}">`;
      html += `<span class="drill-attempt-num">${_fmtTime(a.finished_at || a.started_at)}</span>`;
      html += `<span class="drill-attempt-status">${a.http_status ?? "\u2014"}</span>`;
      if (a.latency_ms) html += `<span class="drill-attempt-latency">${a.latency_ms}ms</span>`;
      if (a.error_message) html += `<span class="drill-attempt-error">${_esc(a.error_message)}</span>`;
      html += `</div>`;
    }
  }

  return html;
}

function _renderIncidentDetail(inc, linkedEvents) {
  let html = `<div class="drill-back">\u2190 back</div>`;

  // Status chain
  const steps = ["opened", "tripped", "reset", "resolved"];
  const st = (inc.status || "").toLowerCase();
  const activeUpTo = st === "resolved" ? 3 : st === "reset" ? 2 : st.includes("ack") ? 1 : 0;
  html += `<div class="probe-status-chain">`;
  for (let i = 0; i < steps.length; i++) {
    const active = i <= activeUpTo;
    html += `<span class="${active ? `probe-incident-step active step-${steps[i]}` : "probe-incident-step"}">${steps[i]}</span>`;
    if (i < steps.length - 1) html += `<span class="probe-status-sep">\u2192</span>`;
  }
  html += `</div>`;

  const rows = [];
  if (inc.incident_id || inc.id) rows.push(["id", inc.incident_id || inc.id]);
  if (inc.title) rows.push(["title", inc.title]);
  if (inc.severity) rows.push(["severity", inc.severity]);
  if (inc.status) rows.push(["status", inc.status]);
  if (inc.opened_at) rows.push(["opened", _fmtTs(inc.opened_at)]);
  if (inc.resolved_at) rows.push(["resolved", _fmtTs(inc.resolved_at)]);

  html += rows.map(([k, v]) => {
    const cls = k === "severity" ? (v === "critical" ? " severity-critical" : " severity-warn") : "";
    return `<div class="probe-detail-row"><span class="probe-detail-key">${_esc(k)}</span><span class="probe-detail-val${cls}">${_esc(String(v))}</span></div>`;
  }).join("");

  // Linked events
  const evts = linkedEvents?.events || linkedEvents || [];
  if (Array.isArray(evts) && evts.length) {
    html += `<div class="drill-section-label">Linked events (${evts.length})</div>`;
    for (const evt of evts.slice(0, 10)) {
      html += `<div class="assembly-row drill-clickable" data-event-id="${_esc(evt.event_id || evt.id || "")}">
        ${_statusDot(evt.last_outcome || evt.status)}
        <span class="ar-time">${_fmtTime(evt.received_at)}</span>
        <span class="ar-id">${_esc((evt.event_id || "").slice(0, 8))}</span>
      </div>`;
    }
  }

  return html;
}

function _renderQuota(overview) {
  let html = "";
  const plan = overview.plan || overview;
  const usage = overview.usage || overview;
  const enforcement = overview.enforcement || {};

  html += `<div class="drill-section-label">Plan</div>`;
  const planRows = [];
  if (plan.display_name || plan.name) planRows.push(["plan", plan.display_name || plan.name]);
  if (plan.price) planRows.push(["price", `\u20AC${plan.price}/mo`]);
  if (plan.status) planRows.push(["status", plan.status]);
  if (plan.renewal_date) planRows.push(["renews", _fmtTs(plan.renewal_date)]);
  html += planRows.map(([k, v]) =>
    `<div class="probe-detail-row"><span class="probe-detail-key">${_esc(k)}</span><span class="probe-detail-val">${_esc(String(v))}</span></div>`
  ).join("");

  // Quota bar
  const used = usage.events_used ?? 0;
  const limit = usage.events_limit ?? 1;
  const pct = Math.min(100, Math.round((used / limit) * 100));
  const barColor = pct > 90 ? "var(--accent2)" : pct > 70 ? "var(--warn)" : "var(--accent)";
  html += `<div class="drill-section-label">Usage</div>`;
  html += `<div class="quota-bar-wrap">
    <div class="quota-bar" style="width:${pct}%;background:${barColor}"></div>
  </div>`;
  html += `<div class="probe-detail-row"><span class="probe-detail-key">events</span><span class="probe-detail-val">${used.toLocaleString()} / ${limit.toLocaleString()}</span></div>`;
  if (usage.retention_days) html += `<div class="probe-detail-row"><span class="probe-detail-key">retention</span><span class="probe-detail-val">${usage.retention_days}d</span></div>`;
  if (usage.reset_date) html += `<div class="probe-detail-row"><span class="probe-detail-key">resets</span><span class="probe-detail-val">${_fmtTs(usage.reset_date)}</span></div>`;

  // Org ID
  if (overview.org_id) {
    html += `<div class="drill-section-label">Organization</div>`;
    html += `<div class="probe-detail-row"><span class="probe-detail-key">org_id</span><span class="probe-detail-val">${_esc(overview.org_id)}</span></div>`;
  }

  // Enforcement
  if (enforcement.quota_status || enforcement.plan_status) {
    html += `<div class="drill-section-label">Enforcement</div>`;
    if (enforcement.quota_status) html += `<div class="probe-detail-row"><span class="probe-detail-key">quota</span><span class="probe-detail-val">${_esc(enforcement.quota_status)}</span></div>`;
    if (enforcement.plan_status) html += `<div class="probe-detail-row"><span class="probe-detail-key">plan</span><span class="probe-detail-val">${_esc(enforcement.plan_status)}</span></div>`;
  }

  return html;
}

// ── Mini-card grid (batch mode) ─────────────────────────────────────

function _renderMiniGrid(details) {
  let html = `<div class="drill-back">\u2190 back</div>`;
  html += `<div class="assembly-grid">`;
  for (const d of details) {
    const status = d.last_outcome || d.status || "";
    const ok = ["delivered", "succeeded", "success"].includes(status);
    html += `<div class="assembly-mini-card drill-clickable" data-event-id="${_esc(d.event_id || d.id || "")}">
      ${_statusDot(status)}
      <div class="mc-ref">${_esc((d.event_id || "").slice(0, 8))}</div>
      <div class="mc-status ${ok ? "mc-ok" : "mc-err"}">${_esc(status)}</div>
    </div>`;
  }
  html += `</div>`;
  return html;
}

// ── Metrics canvas renderer ─────────────────────────────────────────

function _clearMetrics() {
  if (!_metricsCtx || !_metricsCanvas) return;
  _metricsCtx.clearRect(0, 0, _metricsCanvas.width / (window.devicePixelRatio || 1),
    _metricsCanvas.height / (window.devicePixelRatio || 1));
}

function _drawMetricsOverlay(metrics) {
  _clearMetrics();
  if (!_metricsCtx || !_metricsCanvas) return;

  const ctx = _metricsCtx;
  const w = _metricsCanvas.width / (window.devicePixelRatio || 1);
  const h = _metricsCanvas.height / (window.devicePixelRatio || 1);

  const buckets = metrics.buckets || metrics.data || metrics;
  if (!Array.isArray(buckets) || !buckets.length) return;

  // Find max value
  let maxVal = 0;
  for (const b of buckets) {
    const v = b.events_received || b.events_delivered || b.value || 0;
    if (v > maxVal) maxVal = v;
  }
  if (maxVal === 0) return;

  const padX = 40, padY = 30;
  const chartW = w - padX * 2;
  const chartH = h - padY * 2;
  const barW = chartW / buckets.length;

  // Draw area chart for received events
  ctx.globalAlpha = 0.08;
  ctx.fillStyle = "#1F5EFF";
  ctx.beginPath();
  ctx.moveTo(padX, padY + chartH);
  for (let i = 0; i < buckets.length; i++) {
    const v = (b => b.events_received || b.value || 0)(buckets[i]);
    const x = padX + i * barW + barW / 2;
    const y = padY + chartH - (v / maxVal) * chartH;
    ctx.lineTo(x, y);
  }
  ctx.lineTo(padX + chartW, padY + chartH);
  ctx.closePath();
  ctx.fill();

  // Stroke line
  ctx.globalAlpha = 0.25;
  ctx.strokeStyle = "#1F5EFF";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  for (let i = 0; i < buckets.length; i++) {
    const v = (b => b.events_received || b.value || 0)(buckets[i]);
    const x = padX + i * barW + barW / 2;
    const y = padY + chartH - (v / maxVal) * chartH;
    i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
  }
  ctx.stroke();

  // Success overlay (green)
  ctx.globalAlpha = 0.06;
  ctx.fillStyle = "#22c55e";
  ctx.beginPath();
  ctx.moveTo(padX, padY + chartH);
  for (let i = 0; i < buckets.length; i++) {
    const v = buckets[i].events_delivered || 0;
    const x = padX + i * barW + barW / 2;
    const y = padY + chartH - (v / maxVal) * chartH;
    ctx.lineTo(x, y);
  }
  ctx.lineTo(padX + chartW, padY + chartH);
  ctx.closePath();
  ctx.fill();

  // Failed overlay (red)
  ctx.globalAlpha = 0.1;
  ctx.fillStyle = "#ff3c6e";
  ctx.beginPath();
  ctx.moveTo(padX, padY + chartH);
  for (let i = 0; i < buckets.length; i++) {
    const v = buckets[i].events_failed || 0;
    const x = padX + i * barW + barW / 2;
    const y = padY + chartH - (v / maxVal) * chartH;
    ctx.lineTo(x, y);
  }
  ctx.lineTo(padX + chartW, padY + chartH);
  ctx.closePath();
  ctx.fill();

  // Subtle axis
  ctx.globalAlpha = 0.15;
  ctx.strokeStyle = "#4A5E84";
  ctx.lineWidth = 0.5;
  ctx.beginPath();
  ctx.moveTo(padX, padY + chartH);
  ctx.lineTo(padX + chartW, padY + chartH);
  ctx.stroke();

  ctx.globalAlpha = 1;
}

// ═══════════════════════════════════════════════════════════════════
// PUBLIC ASSEMBLY FUNCTIONS — one per intent type
// ═══════════════════════════════════════════════════════════════════

async function assembleEventList(params) {
  const title = params.status
    ? `${params.status} events`
    : `events ${_fmtTime(params.from)} \u2013 ${_fmtTime(params.to)}`;
  const a = _newAssembly(title, "events");
  const body = _leftBody(a);
  body.innerHTML = `<div class="assembly-loading">assembling\u2026</div>`;

  try {
    const data = await gateway.fetchEvents(params);
    const events = data.events || data || [];
    a.data = events;
    body.innerHTML = "";

    if (!events.length) {
      body.innerHTML = `<div class="assembly-empty">no events in this window</div>`;
      return a.name;
    }

    // Progressive render
    for (let i = 0; i < events.length; i += 8) {
      const batch = events.slice(i, i + 8);
      const frag = document.createDocumentFragment();
      for (const evt of batch) {
        const div = document.createElement("div");
        div.innerHTML = _renderEventRow(evt);
        frag.appendChild(div.firstElementChild);
      }
      body.appendChild(frag);
      if (i + 8 < events.length) await _tick();
    }

    // Wire clicks → drill into detail
    body.querySelectorAll(".assembly-row[data-event-id]").forEach(row => {
      row.addEventListener("click", () => {
        const id = row.dataset.eventId;
        if (id) _drillEventDetail(a, id);
        // Highlight active row
        body.querySelectorAll(".assembly-row").forEach(r => r.classList.remove("row-active"));
        row.classList.add("row-active");
      });
    });
  } catch (e) {
    body.innerHTML = `<div class="assembly-empty">error: ${_esc(e.message)}</div>`;
  }

  return a.name;
}

async function assembleDeliveries(params) {
  const title = params.endpointId ? `deliveries \u00b7 ${params.endpointId.slice(0, 8)}` : "deliveries";
  const a = _newAssembly(title, "deliveries");
  const body = _leftBody(a);
  body.innerHTML = `<div class="assembly-loading">assembling\u2026</div>`;

  try {
    const data = await gateway.fetchDeliveries(params);
    const deliveries = data.deliveries || data || [];
    a.data = deliveries;
    body.innerHTML = "";

    if (!deliveries.length) {
      body.innerHTML = `<div class="assembly-empty">no deliveries found</div>`;
      return a.name;
    }

    for (let i = 0; i < deliveries.length; i += 8) {
      const batch = deliveries.slice(i, i + 8);
      const frag = document.createDocumentFragment();
      for (const d of batch) {
        const div = document.createElement("div");
        div.innerHTML = _renderEventRow(d);  // reuse row format
        frag.appendChild(div.firstElementChild);
      }
      body.appendChild(frag);
      if (i + 8 < deliveries.length) await _tick();
    }
  } catch (e) {
    body.innerHTML = `<div class="assembly-empty">error: ${_esc(e.message)}</div>`;
  }

  return a.name;
}

async function assembleEndpoints() {
  const a = _newAssembly("endpoints", "endpoints");
  const body = _leftBody(a);
  body.innerHTML = `<div class="assembly-loading">assembling\u2026</div>`;

  try {
    const data = await gateway.fetchEndpoints();
    const endpoints = data.endpoints || data || [];
    a.data = endpoints;
    body.innerHTML = "";

    for (const ep of endpoints) {
      const div = document.createElement("div");
      div.innerHTML = _renderEndpointRow(ep);
      body.appendChild(div.firstElementChild);
      await _tick();
    }

    body.querySelectorAll(".assembly-row[data-endpoint-id]").forEach(row => {
      row.addEventListener("click", () => {
        const epId = row.dataset.endpointId;
        if (epId) _drillEndpointDetail(a, epId);
        body.querySelectorAll(".assembly-row").forEach(r => r.classList.remove("row-active"));
        row.classList.add("row-active");
      });
    });
  } catch (e) {
    body.innerHTML = `<div class="assembly-empty">error: ${_esc(e.message)}</div>`;
  }

  return a.name;
}

async function assembleSources() {
  const a = _newAssembly("sources", "sources");
  const body = _leftBody(a);
  body.innerHTML = `<div class="assembly-loading">assembling\u2026</div>`;

  try {
    const data = await gateway.fetchSources();
    const sources = data.sources || data || [];
    a.data = sources;
    body.innerHTML = "";

    for (const src of sources) {
      const div = document.createElement("div");
      div.innerHTML = _renderSourceRow(src);
      body.appendChild(div.firstElementChild);
      await _tick();
    }
  } catch (e) {
    body.innerHTML = `<div class="assembly-empty">error: ${_esc(e.message)}</div>`;
  }

  return a.name;
}

async function assembleTopology() {
  const a = _newAssembly("relay topology", "topology");
  const body = _leftBody(a);
  body.innerHTML = `<div class="assembly-loading">assembling\u2026</div>`;

  try {
    const [srcData, epData, connData] = await Promise.all([
      gateway.fetchSources(),
      gateway.fetchEndpoints(),
      gateway.fetchRelayConnections(),
    ]);

    const sources = srcData.sources || srcData || [];
    const endpoints = epData.endpoints || epData || [];
    const connections = connData.connections || connData || [];
    a.data = { sources, endpoints, connections };

    const epMap = new Map(endpoints.map(e => [e.endpoint_id || e.id, e]));
    const srcMap = new Map(sources.map(s => [s.source_id || s.id, s]));

    let html = "";
    for (const conn of connections) {
      const src = srcMap.get(conn.source_id) || {};
      const ep = epMap.get(conn.endpoint_id) || {};
      const active = conn.is_enabled !== false && conn.status !== "archived";
      html += `<div class="assembly-row topology-row">
        <span class="topo-src">${_esc(src.display_name || src.name || conn.source_id || "?")}</span>
        <span class="topo-arrow ${active ? "topo-active" : "topo-inactive"}">\u2192</span>
        <span class="topo-ep">${_esc(ep.name || conn.endpoint_id || "?")}</span>
        <span class="topo-status">${active ? "active" : "paused"}</span>
      </div>`;
    }

    body.innerHTML = html || `<div class="assembly-empty">no connections</div>`;
  } catch (e) {
    body.innerHTML = `<div class="assembly-empty">error: ${_esc(e.message)}</div>`;
  }

  return a.name;
}

async function assembleIncidents(params) {
  const a = _newAssembly("incidents", "incidents");
  const body = _leftBody(a);
  body.innerHTML = `<div class="assembly-loading">assembling\u2026</div>`;

  try {
    const data = await gateway.fetchIncidents(params);
    const incidents = data.incidents || data || [];
    a.data = incidents;
    body.innerHTML = "";

    if (!incidents.length) {
      body.innerHTML = `<div class="assembly-empty">no incidents</div>`;
      return a.name;
    }

    for (const inc of incidents) {
      const div = document.createElement("div");
      div.innerHTML = _renderIncidentRow(inc);
      body.appendChild(div.firstElementChild);
      await _tick();
    }

    body.querySelectorAll(".assembly-row[data-incident-id]").forEach(row => {
      row.addEventListener("click", () => {
        const id = row.dataset.incidentId;
        if (id) _drillIncidentDetail(a, id);
        body.querySelectorAll(".assembly-row").forEach(r => r.classList.remove("row-active"));
        row.classList.add("row-active");
      });
    });
  } catch (e) {
    body.innerHTML = `<div class="assembly-empty">error: ${_esc(e.message)}</div>`;
  }

  return a.name;
}

async function assembleMetrics(params) {
  // Metrics overlay doesn't create a panel — it renders on the canvas layer
  const name = generateName();
  try {
    const data = await gateway.fetchMetrics(params);
    _drawMetricsOverlay(data);
    // Lightweight entry in assemblies map for /clearall
    _assemblies.set(name, {
      el: null, type: "metrics", name, pinned: false,
      data, drillStack: [],
      _isMetrics: true,
    });
  } catch { /* metrics unavailable, silent */ }
  return name;
}

async function assembleQuota() {
  const a = _newAssembly("account", "quota");
  const body = _leftBody(a);
  body.innerHTML = `<div class="assembly-loading">assembling\u2026</div>`;

  try {
    const overview = await gateway.fetchOverview();
    a.data = overview;
    body.innerHTML = _renderQuota(overview);
  } catch (e) {
    body.innerHTML = `<div class="assembly-empty">error: ${_esc(e.message)}</div>`;
  }

  return a.name;
}

async function assembleAudit(params) {
  const a = _newAssembly("audit log", "audit");
  const body = _leftBody(a);
  body.innerHTML = `<div class="assembly-loading">assembling\u2026</div>`;

  try {
    const data = await gateway.fetchAudit(params);
    const entries = data.entries || data.audit || data || [];
    a.data = entries;
    body.innerHTML = "";

    if (!entries.length) {
      body.innerHTML = `<div class="assembly-empty">no audit entries</div>`;
      return a.name;
    }

    for (let i = 0; i < entries.length; i += 8) {
      const batch = entries.slice(i, i + 8);
      const frag = document.createDocumentFragment();
      for (const entry of batch) {
        const div = document.createElement("div");
        div.innerHTML = _renderAuditRow(entry);
        frag.appendChild(div.firstElementChild);
      }
      body.appendChild(frag);
      if (i + 8 < entries.length) await _tick();
    }
  } catch (e) {
    body.innerHTML = `<div class="assembly-empty">error: ${_esc(e.message)}</div>`;
  }

  return a.name;
}

async function assembleDiagnostics(params) {
  const a = _newAssembly(`diag \u00b7 ${params.eventId.slice(0, 8)}`, "diagnostics");
  const body = _leftBody(a);
  body.innerHTML = `<div class="assembly-loading">diagnosing\u2026</div>`;

  try {
    const data = await gateway.fetchDiagnostics(params.eventId);
    a.data = data;

    let html = `<div class="drill-section-label">Admission diagnostics</div>`;
    const diag = data.diagnostics || data;
    if (typeof diag === "object") {
      for (const [k, v] of Object.entries(diag)) {
        html += `<div class="probe-detail-row"><span class="probe-detail-key">${_esc(k)}</span><span class="probe-detail-val">${_esc(String(v))}</span></div>`;
      }
    }
    body.innerHTML = html;
  } catch (e) {
    body.innerHTML = `<div class="assembly-empty">error: ${_esc(e.message)}</div>`;
  }

  return a.name;
}

// ── Drill helpers (right panel within an assembly) ──────────────────

async function _drillEventDetail(a, eventId) {
  _showRight(a);
  const rb = _rightBody(a);
  rb.innerHTML = `<div class="assembly-loading">fetching\u2026</div>`;

  try {
    const detail = await gateway.fetchEventDetail(eventId);
    rb.innerHTML = _renderEventDetail(detail);
    _wireBackBtn(a);

    // Wire event-id links inside detail for deeper drill
    rb.querySelectorAll(".assembly-row[data-event-id]").forEach(row => {
      row.addEventListener("click", () => {
        _pushDrill(a);
        _drillEventDetail(a, row.dataset.eventId);
      });
    });
  } catch (e) {
    rb.innerHTML = `<div class="drill-back">\u2190 back</div><div class="assembly-empty">error: ${_esc(e.message)}</div>`;
    _wireBackBtn(a);
  }
}

async function _drillEndpointDetail(a, endpointId) {
  _showRight(a);
  const rb = _rightBody(a);
  rb.innerHTML = `<div class="assembly-loading">fetching\u2026</div>`;

  try {
    const eps = a.data || [];
    const ep = eps.find(e => (e.endpoint_id || e.id) === endpointId) || { endpoint_id: endpointId };
    const deliveries = await gateway.fetchDeliveries({ endpointId, range: "24h" });
    rb.innerHTML = _renderEndpointDetail(ep, deliveries);
    _wireBackBtn(a);
  } catch (e) {
    rb.innerHTML = `<div class="drill-back">\u2190 back</div><div class="assembly-empty">error: ${_esc(e.message)}</div>`;
    _wireBackBtn(a);
  }
}

async function _drillIncidentDetail(a, incidentId) {
  _showRight(a);
  const rb = _rightBody(a);
  rb.innerHTML = `<div class="assembly-loading">fetching\u2026</div>`;

  try {
    const incidents = a.data || [];
    const inc = incidents.find(i => (i.incident_id || i.id) === incidentId) || { incident_id: incidentId };
    const linkedEvents = inc.endpoint_id
      ? await gateway.fetchEvents({ endpointId: inc.endpoint_id, status: "failed", limit: 20 })
      : [];
    rb.innerHTML = _renderIncidentDetail(inc, linkedEvents);
    _wireBackBtn(a);

    // Wire linked event clicks
    rb.querySelectorAll(".assembly-row[data-event-id]").forEach(row => {
      row.addEventListener("click", () => {
        _pushDrill(a);
        _drillEventDetail(a, row.dataset.eventId);
      });
    });
  } catch (e) {
    rb.innerHTML = `<div class="drill-back">\u2190 back</div><div class="assembly-empty">error: ${_esc(e.message)}</div>`;
    _wireBackBtn(a);
  }
}

// ── Batch assembly (works on the active event list) ─────────────────

async function assembleBatch(params, targetName) {
  // Find the assembly to batch from — specified name or most recent events assembly
  let source = null;
  if (targetName) {
    source = _assemblies.get(targetName);
  } else {
    for (const [, a] of _assemblies) {
      if (a.type === "events" && a.data?.length) source = a;
    }
  }

  if (!source || !source.data?.length) return null;

  const { count = 10, random = false } = params;
  let selected = [...source.data];
  if (random) {
    // Fisher-Yates shuffle
    for (let i = selected.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [selected[i], selected[j]] = [selected[j], selected[i]];
    }
  }
  selected = selected.slice(0, count);

  // Highlight selected rows in source panel
  const body = _leftBody(source);
  const selectedIds = new Set(selected.map(e => e.event_id || e.id));
  body.querySelectorAll(".assembly-row").forEach(r => {
    r.classList.toggle("row-active", selectedIds.has(r.dataset.eventId));
  });

  // Fetch details in parallel
  _showRight(source);
  const rb = _rightBody(source);
  rb.innerHTML = `<div class="assembly-loading">fetching ${count} details\u2026</div>`;

  try {
    const details = await Promise.all(
      selected.map(e => gateway.fetchEventDetail(e.event_id || e.id).catch(() => e))
    );
    rb.innerHTML = _renderMiniGrid(details);
    _wireBackBtn(source);

    // Wire mini-card clicks → full detail
    rb.querySelectorAll(".assembly-mini-card[data-event-id]").forEach(card => {
      card.addEventListener("click", () => {
        _pushDrill(source);
        _drillEventDetail(source, card.dataset.eventId);
      });
    });
  } catch (e) {
    rb.innerHTML = `<div class="assembly-empty">error: ${_esc(e.message)}</div>`;
  }

  return source.name;
}

// ── Direct event detail assembly (from chat) ────────────────────────

async function assembleEventDetail(params) {
  const a = _newAssembly(`event \u00b7 ${params.eventId.slice(0, 8)}`, "event_detail");
  const body = _leftBody(a);
  body.innerHTML = `<div class="assembly-loading">fetching\u2026</div>`;

  try {
    const detail = await gateway.fetchEventDetail(params.eventId);
    a.data = detail;
    body.innerHTML = _renderEventDetail(detail);
  } catch (e) {
    body.innerHTML = `<div class="assembly-empty">error: ${_esc(e.message)}</div>`;
  }

  return a.name;
}

export {
  init,
  clearAll,
  clearOne,
  togglePin,
  getAssembly,
  listAssemblies,
  assembleEventList,
  assembleEventDetail,
  assembleDeliveries,
  assembleEndpoints,
  assembleSources,
  assembleTopology,
  assembleIncidents,
  assembleMetrics,
  assembleQuota,
  assembleAudit,
  assembleDiagnostics,
  assembleBatch,
};
