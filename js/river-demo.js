// river-demo.js — synthetic event generator for River demo mode.

const FLOW = ["delivery.metrics","delivery.metrics","delivery.metrics","delivery.latency","delivery.latency","enforcement.changed"];
const FAIL = ["incident.opened","circuit_breaker.tripped","delivery.anomaly"];
const SOURCES = ["src_alpha", "src_beta", "src_gamma"];

let _timers = [];
let _running = false;
let _ingestFn = null;

function _ref() { return `d_${Date.now()}_${(Math.random()*0xffff|0).toString(16)}`; }
function _pick(a) { return a[Math.random() * a.length | 0]; }
function _rand(a, b) { return a + Math.random() * (b - a); }

function _sched(fn, minMs, maxMs) {
  const t = setTimeout(() => { if (_running) fn(); }, _rand(minMs, maxMs));
  _timers.push(t);
}

function start(ingestFn) {
  _ingestFn = ingestFn;
  _running = true;

  (function tick() {
    if (!_running) return;
    const src = _pick(SOURCES), ref = _ref();
    _ingestFn({ domain: _pick(FLOW), ref, source: src });
    const outcome = Math.random() < 0.92 ? "delivery.success" : "delivery.failed";
    _sched(() => { if (_running) _ingestFn({ domain: outcome, ref: "del_" + ref, source: src }); }, 200, 800);
    _sched(tick, 300, 700);
  })();

  (function burst() {
    if (!_running) return;
    _sched(() => {
      if (!_running) return;
      const s = _pick(SOURCES), n = _rand(8, 16) | 0;
      for (let i = 0; i < n; i++)
        _sched(() => { if (_running) _ingestFn({ domain: _pick(FLOW), ref: _ref(), source: s }); }, i * 20, i * 60);
      burst();
    }, 15000, 25000);
  })();

  (function fail() {
    if (!_running) return;
    _sched(() => {
      if (!_running) return;
      const d = _pick(FAIL), ref = _ref();
      _ingestFn({ domain: d, ref });
      const res = d === "incident.opened" ? "incident.resolved" : "circuit_breaker.reset";
      _sched(() => { if (_running) _ingestFn({ domain: res, ref }); }, 10000, 20000);
      fail();
    }, 30000, 60000);
  })();
}

function stop() {
  _running = false;
  _timers.forEach(clearTimeout);
  _timers.length = 0;
}

export { start, stop };
