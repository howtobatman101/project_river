// drill.js — Interactive drill-down within probe overlays.
// Mutates the overlay body in-place: summary → filtered cards → event detail.
// Each level stores a back-stack so ← returns to the previous view.

const _apiKey = () => window.__RIVER_CONFIG?.key || null;
const _apiOrigin = () => window.location.origin;

// ── Wiring: attach click handlers after overlay body is rendered ─────

function wire(overlayEl, events, probeFn) {
  _wireSummaryRows(overlayEl, events);
  _wireCardRefs(overlayEl);
  overlayEl._drillEvents = events;
  overlayEl._drillProbeFn = probeFn;
  overlayEl._drillStack = [];
}

function _wireSummaryRows(el, events) {
  el.querySelectorAll(".probe-stat-row").forEach(row => {
    const label = row.querySelector(".probe-stat-label");
    const val = row.querySelector(".probe-stat-value");
    if (!label || !val) return;
    const domain = label.textContent;
    if (["Events", "Window", "Rate", "Success", "Failed"].includes(domain)) return;

    row.classList.add("drill-clickable");
    row.addEventListener("click", () => _drillIntoDomain(el, domain, events));
  });
}

function _wireCardRefs(el) {
  el.querySelectorAll(".probe-card").forEach(card => {
    const refEl = card.querySelector(".probe-card-ref");
    if (!refEl) return;
    const ref = refEl.textContent.trim();
    if (!ref || ref === "\u2014") return;

    card.classList.add("drill-clickable");
    card.addEventListener("click", () => _drillIntoEvent(el, ref));
  });
}

// ── Level 1: summary row → filtered cards ───────────────────────────

function _drillIntoDomain(el, domain, events) {
  const body = el.querySelector(".probe-body");
  if (!body) return;

  el._drillStack.push(body.innerHTML);
  const filtered = events.filter(e => e.domain === domain);

  let html = `<div class="drill-back">\u2190 back</div>`;
  if (!filtered.length) {
    html += `<div class="probe-empty">No ${domain} events in buffer</div>`;
  } else {
    html += filtered.slice(0, 20).map(e => {
      const time = _fmtTime(e.ts);
      let card = `<div class="probe-card drill-clickable" data-ref="${_esc(e.ref ?? "")}">
        <span class="probe-card-time">${time}</span>
        <div class="probe-card-domain">${_esc(e.domain)}</div>
        <div class="probe-card-ref">${_esc(e.ref ?? "\u2014")}</div>`;
      if (e.meta && typeof e.meta === "object") {
        card += `<div class="probe-card-meta">`;
        for (const [k, v] of Object.entries(e.meta)) {
          if (v != null) card += `<div class="probe-meta-row"><span class="probe-meta-key">${_esc(k)}</span><span class="probe-meta-val">${_esc(String(v))}</span></div>`;
        }
        card += `</div>`;
      }
      card += `</div>`;
      return card;
    }).join("");
  }

  _updateHeader(el, `${domain} \u00b7 ${filtered.length}`);
  body.innerHTML = html;
  _wireBack(el);

  body.querySelectorAll(".probe-card.drill-clickable").forEach(card => {
    card.addEventListener("click", () => _drillIntoEvent(el, card.dataset.ref));
  });
}

// ── Level 2: event card → full API detail ───────────────────────────

function _isUUID(s) { return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s); }

function _renderLocalEvent(ref, events) {
  const matches = (events || []).filter(e => e.ref === ref);
  if (!matches.length) return `<div class="probe-empty">no local data for ${_esc(ref.slice(0, 16))}</div>`;
  const e = matches[matches.length - 1];
  const rows = [];
  if (e.domain) rows.push(["domain", e.domain]);
  if (e.source) rows.push(["source", e.source]);
  if (e.ref) rows.push(["ref", e.ref]);
  if (e.meta && typeof e.meta === "object") {
    for (const [k, v] of Object.entries(e.meta)) { if (v != null) rows.push([k, String(v)]); }
  }
  let html = `<div class="drill-section-label">Local event data</div>`;
  html += rows.map(([k, v]) =>
    `<div class="probe-detail-row"><span class="probe-detail-key">${_esc(k)}</span><span class="probe-detail-val">${_esc(v)}</span></div>`).join("");
  if (matches.length > 1) {
    html += `<div class="drill-section-label">Timeline (${matches.length} events)</div>`;
    for (const m of matches) html += `<div class="drill-attempt ok"><span class="drill-attempt-num">${_fmtTime(m.ts)}</span><span class="drill-attempt-status">${_esc(m.domain)}</span></div>`;
  }
  return html;
}

async function _drillIntoEvent(el, eventRef) {
  if (!eventRef || eventRef === "\u2014") return;
  const body = el.querySelector(".probe-body");
  if (!body) return;

  el._drillStack.push(body.innerHTML);
  _updateHeader(el, `Event \u00b7 ${eventRef.slice(0, 12)}`);

  // Non-UUID refs (demo mode) — render from local buffer
  if (!_isUUID(eventRef)) {
    body.innerHTML = `<div class="drill-back">\u2190 back</div>` + _renderLocalEvent(eventRef, el._drillEvents);
    _wireBack(el);
    return;
  }

  body.innerHTML = `<div class="drill-back">\u2190 back</div><div class="assembly-loading">fetching ${_esc(eventRef.slice(0, 12))}\u2026</div>`;
  _wireBack(el);

  const key = _apiKey();
  if (!key) {
    body.innerHTML = `<div class="drill-back">\u2190 back</div><div class="probe-empty">no API key — detail requires live connection</div>`;
    _wireBack(el);
    return;
  }

  try {
    const r = await fetch(`${_apiOrigin()}/v1/control-plane/events/${eventRef}?key=${key}`);
    if (!r.ok) throw new Error(`${r.status}`);
    const data = await r.json();
    body.innerHTML = `<div class="drill-back">\u2190 back</div>` + _renderEventDetail(data);
    _wireBack(el);
    _wireEndpointDrill(el, body);
  } catch (e) {
    body.innerHTML = `<div class="drill-back">\u2190 back</div><div class="probe-empty">could not fetch: ${_esc(e.message)}</div>`;
    _wireBack(el);
  }
}

function _renderEventDetail(data) {
  let html = "";

  // Attempt chain
  if (data.attempts?.length) {
    html += `<div class="drill-section-label">Delivery attempts</div>`;
    html += `<div class="probe-status-chain">`;
    for (let i = 0; i < data.attempts.length; i++) {
      const a = data.attempts[i];
      const ok = a.outcome === "delivered" || a.outcome === "succeeded" || a.outcome === "success";
      const cls = ok ? "probe-status-step active step-succeeded" : "probe-status-step active step-failed";
      html += `<span class="${cls}">#${a.attempt_no} ${a.http_status || ""}</span>`;
      if (i < data.attempts.length - 1) html += `<span class="probe-status-sep">\u2192</span>`;
    }
    html += `</div>`;

    for (const a of data.attempts) {
      const ok = a.outcome === "delivered" || a.outcome === "succeeded" || a.outcome === "success";
      const latency = a.latency_ms || (a.started_at && a.finished_at ? Math.round((new Date(a.finished_at) - new Date(a.started_at))) : null);
      html += `<div class="drill-attempt ${ok ? "ok" : "err"}">`;
      html += `<span class="drill-attempt-num">#${a.attempt_no}</span>`;
      html += `<span class="drill-attempt-status">${a.http_status ?? "\u2014"}</span>`;
      if (latency != null) html += `<span class="drill-attempt-latency">${latency}ms</span>`;
      if (a.error_message) html += `<span class="drill-attempt-error">${_esc(a.error_message)}</span>`;
      html += `</div>`;
    }
  }

  // Fields
  const rows = [];
  if (data.source_name) rows.push(["source", data.source_name]);
  if (data.endpoint_name) rows.push(["endpoint", data.endpoint_name]);
  if (data.endpoint_url) rows.push(["url", data.endpoint_url]);
  if (data.verify_status) rows.push(["verify", data.verify_status]);
  if (data.idempotency_key) rows.push(["idemp. key", data.idempotency_key]);
  if (data.reject_count > 0) rows.push(["duplicates rejected", data.reject_count]);
  if (data.received_at) rows.push(["received", data.received_at.replace("T", " ").slice(0, 19)]);

  if (rows.length) {
    html += `<div class="drill-section-label">Metadata</div>`;
    html += rows.map(([k, v]) =>
      `<div class="probe-detail-row"><span class="probe-detail-key">${_esc(k)}</span><span class="probe-detail-val drill-ep-link" data-endpoint="${_esc(data.endpoint_name || "")}">${_esc(String(v))}</span></div>`
    ).join("");
  }

  // Payload
  const payload = data.payload_json || data.payload_raw;
  if (payload) {
    html += `<div class="drill-section-label">Payload</div>`;
    const text = typeof payload === "string" ? payload : JSON.stringify(payload, null, 2);
    html += `<div class="probe-payload">${_esc(text.slice(0, 400))}</div>`;
  }

  // Linked incident
  if (data.incident) {
    html += `<div class="drill-section-label">Linked incident</div>`;
    const sev = data.incident.severity === "critical" ? "severity-critical" : "severity-warn";
    html += `<div class="probe-detail-row"><span class="probe-detail-key">${_esc(data.incident.title || "incident")}</span><span class="probe-detail-val ${sev}">${data.incident.status}</span></div>`;
  }

  return html;
}

// ── Level 3: endpoint health inline ─────────────────────────────────

function _wireEndpointDrill(el, body) {
  // placeholder — endpoint name clicks could fetch /endpoints/health
}

// ── Navigation ──────────────────────────────────────────────────────

function _wireBack(el) {
  const back = el.querySelector(".drill-back");
  if (!back) return;
  back.addEventListener("click", () => {
    const body = el.querySelector(".probe-body");
    if (!body || !el._drillStack?.length) return;
    body.innerHTML = el._drillStack.pop();
    _restoreHeader(el);
    _wireSummaryRows(el, el._drillEvents || []);
    _wireCardRefs(el);
  });
}

function _updateHeader(el, text) {
  const hdr = el.querySelector(".probe-header > span");
  if (!hdr) return;
  if (!el._drillOrigHeader) el._drillOrigHeader = hdr.textContent;
  hdr.textContent = text;
}

function _restoreHeader(el) {
  if (!el._drillOrigHeader) return;
  const hdr = el.querySelector(".probe-header > span");
  if (hdr) hdr.textContent = el._drillOrigHeader;
  if (!el._drillStack?.length) el._drillOrigHeader = null;
}

function _esc(s) { return String(s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;"); }
function _fmtTime(ts) { const d = new Date(ts); return [d.getHours(),d.getMinutes(),d.getSeconds()].map(n=>String(n).padStart(2,"0")).join(":"); }

export { wire };
