// river-demo.js — Synthetic Duerelay event generator for River demo mode.
//
// Simulates the webhook delivery lifecycle:
//   event.ingested → delivery.success | delivery.retrying → delivery.failed
// With occasional incidents and circuit breaker events.

const ENDPOINTS = [
  "payments-webhook",
  "inventory-sync",
  "notification-service",
];

let _timers = [];
let _running = false;
let _ingestFn = null;

function _ref() { return `evt_${Date.now()}_${(Math.random()*0xffff|0).toString(16)}`; }
function _pick(a) { return a[Math.random() * a.length | 0]; }
function _rand(a, b) { return a + Math.random() * (b - a); }

function _sched(fn, minMs, maxMs) {
  const t = setTimeout(() => { if (_running) fn(); }, _rand(minMs, maxMs));
  _timers.push(t);
}

function start(ingestFn) {
  _ingestFn = ingestFn;
  _running = true;

  // Main flow: ingest → delivery outcome
  (function tick() {
    if (!_running) return;
    const ep = _pick(ENDPOINTS), ref = _ref();
    const status = 200 + Math.floor(Math.random() * 4) * 100; // 200, 300, 400, 500ish

    // Event arrives
    _ingestFn({ domain: "event.ingested", ref, source: ep, meta: { event_key: "webhook.event" } });

    // Delivery outcome after processing delay
    const r = Math.random();
    if (r < 0.82) {
      // Success — light, fast
      const ms = _rand(50, 400) | 0;
      _sched(() => { if (_running) _ingestFn({ domain: "delivery.success", ref, source: ep, meta: { http_status: 200, latency_ms: ms, attempt_no: 1, endpoint: `https://${ep}.example.com/webhook`, payload_preview: '{"event":"invoice.paid","id":"inv_' + ref.slice(-8) + '"}' } }); }, 200, 600);
    } else if (r < 0.94) {
      // Retrying — noticeable
      const ms = _rand(1000, 5000) | 0;
      _sched(() => { if (_running) _ingestFn({ domain: "delivery.retrying", ref, source: ep, meta: { http_status: 503, error_code: "timeout", attempt_no: 1, max_attempts: 8, endpoint: `https://${ep}.example.com/webhook`, latency_ms: ms } }); }, 300, 800);
      // Eventually succeeds or fails
      _sched(() => {
        if (!_running) return;
        const outcome = Math.random() < 0.7 ? "delivery.success" : "delivery.failed";
        const finalMeta = outcome === "delivery.success"
          ? { http_status: 200, latency_ms: ms, attempt_no: 3, endpoint: `https://${ep}.example.com/webhook` }
          : { http_status: 500, error_code: "server_error", attempt_no: 8, max_attempts: 8, endpoint: `https://${ep}.example.com/webhook` };
        _ingestFn({ domain: outcome, ref, source: ep, meta: finalMeta });
      }, 3000, 8000);
    } else {
      // Immediate failure — heavy
      _sched(() => { if (_running) _ingestFn({ domain: "delivery.failed", ref, source: ep, meta: { http_status: 502, error_code: "connection_refused", attempt_no: 1, endpoint: `https://${ep}.example.com/webhook`, payload_preview: '{"event":"order.created","id":"ord_' + _ref().slice(-6) + '"}' } }); }, 200, 500);
    }

    _sched(tick, 400, 900);
  })();

  // Burst: sudden spike of events on one endpoint
  (function burst() {
    if (!_running) return;
    _sched(() => {
      if (!_running) return;
      const ep = _pick(ENDPOINTS), n = _rand(6, 14) | 0;
      for (let i = 0; i < n; i++) {
        _sched(() => {
          if (!_running) return;
          const ref = _ref();
          _ingestFn({ domain: "event.ingested", ref, source: ep });
          _sched(() => { if (_running) _ingestFn({ domain: "delivery.success", ref, source: ep, meta: { http_status: 200, total_ms: _rand(30, 200) | 0, attempt_no: 1 } }); }, 150, 500);
        }, i * 30, i * 80);
      }
      burst();
    }, 12000, 22000);
  })();

  // Incidents: rare, heavy, demand attention
  (function incident() {
    if (!_running) return;
    _sched(() => {
      if (!_running) return;
      const ep = _pick(ENDPOINTS);
      const incRef = `inc_${Date.now().toString(36)}`;
      _ingestFn({ domain: "incident.opened", ref: ep, source: ep, meta: { reason: "failure_rate_exceeded", severity: "critical", affected: `${(_rand(12,200)|0)} deliveries` } });
      _sched(() => { if (_running) _ingestFn({ domain: "circuit.tripped", ref: ep, source: ep, meta: { health: "critical", severity: "critical" } }); }, 2000, 5000);
      const openedAt = Date.now();
      _sched(() => {
        if (!_running) return;
        _ingestFn({ domain: "circuit.reset", ref: ep, source: ep, meta: { health: "recovering", duration_s: ((Date.now() - openedAt) / 1000 | 0) } });
        _sched(() => { if (_running) _ingestFn({ domain: "incident.resolved", ref: ep, source: ep, meta: { duration_s: ((Date.now() - openedAt) / 1000 | 0) } }); }, 1000, 3000);
      }, 20000, 40000);
      incident();
    }, 45000, 90000);
  })();
}

function stop() {
  _running = false;
  _timers.forEach(clearTimeout);
  _timers.length = 0;
}

export { start, stop };
