// duerelay-source.js — Duerelay SSE connector for River.
//
// Connects to two Duerelay streams:
//   1. /v1/control-plane/listen — ingest events + delivery outcomes
//   2. /v1/signals — incidents, circuit breakers, enforcement
//
// River is Duerelay's data interaction surface. It speaks Duerelay vocabulary.

import * as source from "./source.js";

let _listenConn = null;
let _signalConn = null;

// ── Listen stream: ingest + delivery outcomes ─────────────────────
function _mapListenEvent(raw, eventType) {
  if (eventType === "connected" || eventType === "ping") return null;

  // Delivery outcome events (emitted by worker)
  if (raw?.type === "delivery.success") {
    return {
      domain: "delivery.success",
      ref: raw.event_id || null,
      source: raw.endpoint_id || "duerelay",
      meta: { http_status: raw.http_status, latency_ms: raw.latency_ms || raw.total_ms, attempt_no: raw.attempt_no, endpoint: raw.endpoint_url || raw.endpoint_name, payload_preview: raw.payload_preview },
    };
  }
  if (raw?.type === "delivery.retrying") {
    return {
      domain: "delivery.retrying",
      ref: raw.event_id || null,
      source: raw.endpoint_id || "duerelay",
      meta: { http_status: raw.http_status, error_code: raw.error_code, attempt_no: raw.attempt_no, max_attempts: raw.max_attempts, latency_ms: raw.latency_ms || raw.total_ms, endpoint: raw.endpoint_url || raw.endpoint_name },
    };
  }
  if (raw?.type === "delivery.failed") {
    return {
      domain: "delivery.failed",
      ref: raw.event_id || null,
      source: raw.endpoint_id || "duerelay",
      meta: { http_status: raw.http_status, error_code: raw.error_code, attempt_no: raw.attempt_no, endpoint: raw.endpoint_url || raw.endpoint_name, payload_preview: raw.payload_preview },
    };
  }

  // Ingest events (original webhook admitted)
  const body = typeof raw === "string" ? null : (raw?.body ?? raw);
  if (!body) return null;

  // If body has Duerelay adapter fields (wiki, source_label), use them for strand separation
  // This keeps Wikipedia/Binance showcase strands working
  if (body.wiki || body.source_label) {
    return {
      domain: body.domain || "event.ingested",
      ref: body.ref || raw?.id || null,
      source: body.wiki || body.source_label || "duerelay",
      meta: body.meta || null,
    };
  }

  // Standard Duerelay ingest event — strand by endpoint
  return {
    domain: "event.ingested",
    ref: raw?.id || raw?.event_key || null,
    source: raw?.source_id || "duerelay",
    meta: { event_key: raw?.event_key || null, endpoint: raw?.endpoint_name || raw?.endpoint_id, source_name: raw?.source_name },
  };
}

// ── Signals stream: incidents, circuit breakers, enforcement ──────
function _mapSignalEvent(raw, eventType) {
  if (eventType === "heartbeat") return null;

  const type = raw?.type || raw?.event || "";

  if (type === "incident.opened") {
    return {
      domain: "incident.opened",
      ref: raw.incident_id || raw.endpoint_id || null,
      source: raw.endpoint_id || "system",
      meta: { reason: raw.reason, severity: raw.severity, affected: raw.affected, endpoint: raw.endpoint_name },
    };
  }
  if (type === "incident.resolved") {
    return {
      domain: "incident.resolved",
      ref: raw.incident_id || raw.endpoint_id || null,
      source: raw.endpoint_id || "system",
      meta: { duration_s: raw.duration_s, severity: raw.severity },
    };
  }
  if (type === "circuit_breaker.tripped") {
    return {
      domain: "circuit.tripped",
      ref: raw.endpoint_id || null,
      source: raw.endpoint_id || "system",
      meta: { health: raw.health, severity: raw.severity || "critical" },
    };
  }
  if (type === "circuit_breaker.reset") {
    return {
      domain: "circuit.reset",
      ref: raw.endpoint_id || null,
      source: raw.endpoint_id || "system",
      meta: { health: "recovering", duration_s: raw.duration_s },
    };
  }
  if (type === "enforcement.changed") {
    return {
      domain: "enforcement.changed",
      ref: raw.dimension || null,
      source: "system",
      meta: { state: raw.state, dimension: raw.dimension },
    };
  }

  return null;
}

// ── Connect / disconnect ─────────────────────────────────────────
function start(opts = {}) {
  if (_listenConn) return;
  const { sourceId, endpointId, key, url } = opts;
  if ((!sourceId && !endpointId) || !key) {
    console.warn("duerelay-source: sourceId/endpointId and key required");
    return;
  }

  const origin = url || window.location.origin;
  const idParam = endpointId ? `endpoint_id=${endpointId}` : `source_id=${sourceId}`;

  // Listen stream — ingest events + delivery outcomes
  const listenUrl = `${origin}/v1/control-plane/listen?${idParam}&environment=production&key=${key}`;
  _listenConn = source.connectSSE(listenUrl, { mapEvent: _mapListenEvent });

  // Signals stream — incidents, circuit breakers, enforcement
  const signalUrl = `${origin}/v1/signals?key=${key}`;
  _signalConn = source.connectSSE(signalUrl, { mapEvent: _mapSignalEvent });
}

function stop() {
  if (_listenConn) { _listenConn.disconnect(); _listenConn = null; }
  if (_signalConn) { _signalConn.disconnect(); _signalConn = null; }
}

export { start, stop };
