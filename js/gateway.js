// gateway.js — Duerelay REST client for River assemblies.
//
// Thin fetch wrappers. No state, no caching. Pure data retrieval.
// All calls use the API key from window.__RIVER_CONFIG or URL params.

const _key = () => {
  if (window.__RIVER_CONFIG?.key) return window.__RIVER_CONFIG.key;
  return new URLSearchParams(window.location.search).get("key");
};

const _origin = () => window.location.origin;

function _qs(obj) {
  const p = new URLSearchParams();
  p.set("key", _key());
  for (const [k, v] of Object.entries(obj)) {
    if (v != null && v !== "") p.set(k, v);
  }
  return p.toString();
}

async function _get(path, params = {}) {
  const url = `${_origin()}${path}?${_qs(params)}`;
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${r.status} ${r.statusText}`);
  return r.json();
}

// ── Events ──────────────────────────────────────────────────────────

async function fetchEvents(opts = {}) {
  const { from, to, status, endpointId, sourceId, search, limit = 100 } = opts;
  return _get("/v1/control-plane/events", {
    from, to, status, endpoint_id: endpointId,
    source_id: sourceId, search, limit,
  });
}

async function fetchEventDetail(eventId) {
  return _get(`/v1/control-plane/events/${eventId}`);
}

// ── Deliveries ──────────────────────────────────────────────────────

async function fetchDeliveries(opts = {}) {
  const { range, status, endpointId, sourceId, traffic, limit = 100 } = opts;
  const path = endpointId
    ? `/v1/control-plane/endpoints/${endpointId}/deliveries`
    : "/v1/control-plane/deliveries";
  return _get(path, { range, status, source_id: sourceId, traffic, limit });
}

// ── Endpoints ───────────────────────────────────────────────────────

async function fetchEndpoints() {
  return _get("/v1/control-plane/endpoints");
}

async function fetchEndpointHealth() {
  // SSE endpoint — return raw response for streaming
  const url = `${_origin()}/v1/control-plane/endpoints/health?key=${_key()}`;
  const r = await fetch(url, { headers: { Accept: "text/event-stream" } });
  if (!r.ok) throw new Error(`${r.status}`);
  return r;
}

// ── Sources ─────────────────────────────────────────────────────────

async function fetchSources() {
  return _get("/v1/control-plane/inbound-sources");
}

// ── Relay connections ───────────────────────────────────────────────

async function fetchRelayConnections() {
  return _get("/v1/control-plane/relay-connections");
}

// ── Incidents ───────────────────────────────────────────────────────

async function fetchIncidents(opts = {}) {
  const { status, range, severity, endpointId } = opts;
  return _get("/v1/control-plane/incidents", {
    status, range, severity, endpoint_id: endpointId,
  });
}

// ── Metrics ─────────────────────────────────────────────────────────

async function fetchMetrics(opts = {}) {
  const { granularity = "hourly", window: w, endpointId } = opts;
  return _get("/v1/control-plane/metrics", {
    granularity, window: w, endpoint_id: endpointId,
  });
}

// ── Overview ────────────────────────────────────────────────────────

async function fetchOverview() {
  return _get("/v1/control-plane/overview");
}

// ── Audit ───────────────────────────────────────────────────────────

async function fetchAudit(opts = {}) {
  const { range, actor, action_type } = opts;
  return _get("/v1/control-plane/audit", { range, actor, action_type });
}

// ── Diagnostics ─────────────────────────────────────────────────────

async function fetchDiagnostics(eventId) {
  return _get(`/v1/control-plane/events/${eventId}/diagnostics`);
}

// ── Enforcement state ───────────────────────────────────────────────

async function fetchEnforcement() {
  return _get("/v1/control-plane/enforcement-state");
}

export {
  fetchEvents, fetchEventDetail,
  fetchDeliveries,
  fetchEndpoints, fetchEndpointHealth,
  fetchSources,
  fetchRelayConnections,
  fetchIncidents,
  fetchMetrics,
  fetchOverview,
  fetchAudit,
  fetchDiagnostics,
  fetchEnforcement,
};
