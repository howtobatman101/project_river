// river.js — canvas particle engine + ring buffer + catch mechanic.
const POOL_SIZE = 300;
const RING_SIZE = 500;
const MAX_ACTIVE = 250;
const MAX_ACTIVE_MOBILE = 100;
const TRAIL_LEN = 6;
const IDLE_THRESHOLD_MS = 5000;
const AMBIENT_INTERVAL_MS = 800;

const EVENT_MAP = {
  "webhook.received":        { type: "flow", color: "#1F5EFF", radius: [2, 3.5], maxLife: 180 },
  "delivery.success":        { type: "flow", color: "#22c55e", radius: [1.5, 2.5], maxLife: 120 },
  "delivery.failed":         { type: "fail", color: "#ff3c6e", radius: [2.5, 4], maxLife: 0   },
  "delivery.metrics":        { type: "flow", color: "#1F5EFF", radius: [2, 3],   maxLife: 180 },
  "delivery.latency":        { type: "flow", color: "#7b4fff", radius: [2, 3],   maxLife: 120 },
  "enforcement.changed":     { type: "flow", color: "#b07d2a", radius: [2.5, 3], maxLife: 90  },
  "enforcement.nominal":     { type: "flow", color: "#4A5E84", radius: [2, 2.5], maxLife: 100 },
  "incident.opened":         { type: "fail", color: "#ff3c6e", radius: [5, 8],   maxLife: 0   },
  "circuit_breaker.tripped": { type: "fail", color: "#b07d2a", radius: [4, 6],   maxLife: 0   },
  "delivery.anomaly":        { type: "fail", color: "#ff3c6e", radius: [3, 5],   maxLife: 0   },
};

const RESOLVE_EVENTS = new Set(["incident.resolved", "circuit_breaker.reset"]);
const DEFAULT_FLOW = { type: "flow", color: "#4A5E84", radius: [2, 2], maxLife: 150 };
let _canvas = null, _ctx = null, _raf = null;
let _alive = false, _visible = false, _tickTimer = null;
let _demo = false, _demoTimers = [], _lastEventTime = 0;
let _intensity = 0, _ambientTimer = null;
let _width = 0, _height = 0, _observer = null;

const _pool = [];
let _activeCount = 0;
function _maxActive() { return _width < 600 ? MAX_ACTIVE_MOBILE : MAX_ACTIVE; }

const _lanes = new Map();
let _laneCount = 0;
function _lane(src) {
  if (!src) return null;
  if (!_lanes.has(src)) { _lanes.set(src, _laneCount); _laneCount++; }
  return _lanes.get(src);
}
const _ring = new Array(RING_SIZE);
let _ringHead = 0, _ringCount = 0;
function _ringPush(event) {
  _ring[_ringHead] = { ts: performance.now(), domain: event.domain, source: event.source ?? null, ref: event.ref ?? null };
  _ringHead = (_ringHead + 1) % RING_SIZE;
  if (_ringCount < RING_SIZE) _ringCount++;
}

function probe(filter = {}) {
  const results = [];
  const start = (_ringHead - _ringCount + RING_SIZE) % RING_SIZE;
  for (let i = 0; i < _ringCount; i++) {
    const e = _ring[(start + i) % RING_SIZE];
    if (filter.source && e.source !== filter.source) continue;
    if (filter.from && e.ts < filter.from) continue;
    if (filter.to && e.ts > filter.to) continue;
    if (filter.domain && e.domain !== filter.domain) continue;
    results.push(e);
  }
  return results;
}

function getLanes() { return new Map(_lanes); }
function _createParticle() {
  return { active: false, x: 0, y: 0, vx: 0, vy: 0, radius: 2, baseRadius: 2,
    color: "#fff", alpha: 1, life: 0, maxLife: 180, type: "flow", ref: null, age: 0,
    trail: new Float32Array(TRAIL_LEN * 2), trailIdx: 0,
    fadeOut: false, fadeLife: 0, fadeMax: 0,
    caught: false, domain: null, source: null };
}

function _initPool() {
  _pool.length = 0;
  for (let i = 0; i < POOL_SIZE; i++) _pool.push(_createParticle());
  _activeCount = 0;
}

function _acquire() {
  for (let i = 0; i < POOL_SIZE; i++) { if (!_pool[i].active) return _pool[i]; }
  if (_activeCount >= _maxActive()) {
    let oldest = null, oldestAge = -1;
    for (let i = 0; i < POOL_SIZE; i++) {
      const p = _pool[i];
      if (p.active && p.type === "flow" && !p.caught && p.age > oldestAge) { oldest = p; oldestAge = p.age; }
    }
    if (oldest) { oldest.active = false; _activeCount--; return oldest; }
  }
  return null;
}
function _rand(a, b) { return a + Math.random() * (b - a); }

function _resetParticle(p, type, spec, ref) {
  const r = spec ? _rand(spec.radius[0], spec.radius[1]) : 1.5;
  p.active = true;  p.type = type;  p.radius = r;  p.baseRadius = r;
  p.color = spec?.color ?? "#4A5E84";  p.ref = ref;  p.age = 0;
  p.fadeOut = false;  p.trailIdx = 0;  p.trail.fill(0);
  p.life = spec?.maxLife ?? 200;  p.maxLife = p.life;
  p.caught = false;  p.domain = null;  p.source = null;
  _activeCount++;
}

function _ensureDimensions() {
  if (_width > 0 && _height > 0) return true;
  resize();
  return _width > 0 && _height > 0;
}

function _spawnFlow(spec, ref, source, domain) {
  if (!_ensureDimensions()) return;
  const p = _acquire();
  if (!p) return;
  _resetParticle(p, "flow", spec, ref);
  p.domain = domain ?? null;  p.source = source ?? null;
  p.radius *= (1 + _intensity * 0.4);  p.baseRadius = p.radius;
  p.x = -p.radius;
  const li = _lane(source);
  if (li !== null && _laneCount > 0) {
    const bH = _height / _laneCount;
    p.y = _rand(li * bH + bH * 0.1, li * bH + bH * 0.9);
  } else {
    p.y = _rand(_height * 0.08, _height * 0.92);
  }
  p.alpha = _rand(0.6, 0.9) + _intensity * 0.15;
  p.vx = (_width + p.radius * 2) / p.maxLife;
  p.vy = 0;
}

function _spawnFail(spec, ref, domain) {
  if (!_ensureDimensions()) return;
  const p = _acquire();
  if (!p) return;
  _resetParticle(p, "fail", spec, ref);
  p.domain = domain ?? null;
  p.x = _rand(_width * 0.2, _width * 0.8);
  p.y = _rand(_height * 0.2, _height * 0.8);
  p.alpha = 0.9;  p.life = 0;  p.maxLife = 0;
  p.vx = _rand(-0.15, 0.15);  p.vy = _rand(-0.1, 0.1);
}

function _spawnAmbient() {
  if (!_ensureDimensions()) return;
  const p = _acquire();
  if (!p) return;
  _resetParticle(p, "ambient", null, null);
  p.x = -1.5;  p.y = _rand(_height * 0.1, _height * 0.9);
  p.alpha = 0.15;  p.vx = (_width + 3) / 200;  p.vy = 0;
}

function _resolveRef(ref) {
  if (!ref) return;
  for (let i = 0; i < POOL_SIZE; i++) {
    const p = _pool[i];
    if (p.active && p.type === "fail" && p.ref === ref && !p.fadeOut)
      { p.fadeOut = true; p.fadeLife = 120; p.fadeMax = 120; }
  }
}

function _update() {
  const now = performance.now();
  const idle = (now - _lastEventTime) > IDLE_THRESHOLD_MS;
  _intensity = Math.max(0, _intensity - 0.004);
  const surge = 1 + _intensity * 1.5;
  for (let i = 0; i < POOL_SIZE; i++) {
    const p = _pool[i];
    if (!p.active) continue;
    if (p.caught) continue;  // frozen — skip physics

    p.age++;

    // Fade-out (for resolved fail particles)
    if (p.fadeOut) {
      p.fadeLife--;
      p.alpha = Math.max(0, (p.fadeLife / p.fadeMax) * 0.9);
      if (p.fadeLife <= 0) { p.active = false; _activeCount--; continue; }
    }

    // Flow + ambient: age-based fade
    if (p.type !== "fail" || p.fadeOut) {
      if (p.maxLife > 0) {
        p.life--;
        if (p.life <= 0) { p.active = false; _activeCount--; continue; }
        // Fade alpha in last 30% of life
        const lifeRatio = p.life / p.maxLife;
        if (lifeRatio < 0.3 && !p.fadeOut) {
          p.alpha = lifeRatio / 0.3 * 0.8;
        }
      }
    }

    // Fail particles: slow swell
    if (p.type === "fail" && !p.fadeOut) {
      p.radius = p.baseRadius + p.age * 0.002;
    }

    // Movement — surge accelerates flow, amplifies wobble
    p.x += p.vx * (p.type === "flow" ? surge : 1);
    if (p.type === "flow") {
      p.y += Math.sin(p.age * 0.05) * (0.3 + _intensity * 0.8);
    } else {
      p.y += p.vy;
    }

    // Trail: store position every 3 frames
    if (p.age % 3 === 0) {
      const idx = (p.trailIdx % TRAIL_LEN) * 2;
      p.trail[idx] = p.x;
      p.trail[idx + 1] = p.y;
      p.trailIdx++;
    }

    // Out of bounds
    if (p.x > _width + p.radius * 2 || p.y < -20 || p.y > _height + 20) {
      p.active = false;
      _activeCount--;
    }
  }

  // Idle ambient spawning
  if (idle && !_ambientTimer) {
    _ambientTimer = setInterval(() => {
      if (_alive) _spawnAmbient();
    }, AMBIENT_INTERVAL_MS);
  } else if (!idle && _ambientTimer) {
    clearInterval(_ambientTimer);
    _ambientTimer = null;
  }
}

function _draw() {
  _ctx.clearRect(0, 0, _width, _height);
  const showTrails = _width >= 600;

  for (let i = 0; i < POOL_SIZE; i++) {
    const p = _pool[i];
    if (!p.active) continue;

    // Trail
    if (showTrails && p.type === "flow" && p.trailIdx > 1) {
      _ctx.beginPath();
      const count = Math.min(p.trailIdx, TRAIL_LEN);
      let started = false;
      for (let t = 0; t < count; t++) {
        const ti = ((p.trailIdx - count + t) % TRAIL_LEN) * 2;
        const tx = p.trail[ti];
        const ty = p.trail[ti + 1];
        if (tx === 0 && ty === 0) continue;
        if (!started) { _ctx.moveTo(tx, ty); started = true; }
        else _ctx.lineTo(tx, ty);
      }
      if (started) {
        _ctx.lineTo(p.x, p.y);
        _ctx.strokeStyle = p.color;
        _ctx.globalAlpha = p.alpha * (0.3 + _intensity * 0.35);
        _ctx.lineWidth = Math.max(1, p.radius * 0.6);
        _ctx.stroke();
      }
    }

    // Glow halo for fail particles
    if (p.type === "fail" && !p.fadeOut) {
      const grad = _ctx.createRadialGradient(p.x, p.y, p.radius * 0.5, p.x, p.y, p.radius * 3);
      grad.addColorStop(0, p.color);
      grad.addColorStop(1, "transparent");
      _ctx.globalAlpha = p.alpha * 0.25;
      _ctx.fillStyle = grad;
      _ctx.beginPath();
      _ctx.arc(p.x, p.y, p.radius * 3, 0, Math.PI * 2);
      _ctx.fill();
    }

    // Core circle
    _ctx.globalAlpha = p.alpha;
    _ctx.fillStyle = p.color;
    _ctx.beginPath();
    _ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
    _ctx.fill();

    // Caught: bright ring + pulse glow
    if (p.caught) {
      const pulse = 0.6 + 0.4 * Math.sin(performance.now() * 0.004);
      _ctx.globalAlpha = pulse;
      _ctx.strokeStyle = p.color;
      _ctx.lineWidth = 1.5;
      _ctx.beginPath();
      _ctx.arc(p.x, p.y, p.radius + 6, 0, Math.PI * 2);
      _ctx.stroke();
      const grd = _ctx.createRadialGradient(p.x, p.y, p.radius, p.x, p.y, p.radius + 12);
      grd.addColorStop(0, p.color);
      grd.addColorStop(1, "transparent");
      _ctx.globalAlpha = pulse * 0.2;
      _ctx.fillStyle = grd;
      _ctx.beginPath();
      _ctx.arc(p.x, p.y, p.radius + 12, 0, Math.PI * 2);
      _ctx.fill();
    }
  }

  _ctx.globalAlpha = 1;
}

function _frame() {
  if (!_visible) return;
  _draw();
  _raf = requestAnimationFrame(_frame);
}

import * as demo from "./river-demo.js";
function _startDemo() { _demo = true; demo.start(ingest); }
function _stopDemo() { _demo = false; demo.stop(); }

function resize() {
  if (!_canvas) return;
  const rect = _canvas.parentElement?.getBoundingClientRect();
  if (!rect) return;
  const dpr = window.devicePixelRatio || 1;
  _width = rect.width;
  _height = rect.height;
  _canvas.width = _width * dpr;
  _canvas.height = _height * dpr;
  _ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function init(canvas) {
  if (!canvas) return;
  _canvas = canvas;
  _ctx = canvas.getContext("2d");
  _initPool();
  resize();

  _observer = new ResizeObserver(() => resize());
  _observer.observe(canvas.parentElement ?? canvas);
}

function _cancelRaf() { if (_raf) { cancelAnimationFrame(_raf); _raf = null; } }

function start(demo) {
  if (!_alive) {
    _alive = true; _lastEventTime = performance.now();
    if (demo) _startDemo();
    _tickTimer = setInterval(_update, 16);
  }
  if (!_visible) { _visible = true; resize(); _raf = requestAnimationFrame(_frame); }
}

function show() {
  if (!_alive || _visible) return;
  _visible = true; resize(); _raf = requestAnimationFrame(_frame);
}

function hide() { _visible = false; _cancelRaf(); }

function stop() {
  _alive = false; _visible = false; _cancelRaf();
  if (_tickTimer) { clearInterval(_tickTimer); _tickTimer = null; }
  if (_ambientTimer) { clearInterval(_ambientTimer); _ambientTimer = null; }
  _stopDemo();
}

function ingest(event) {
  if (!_alive || !event?.domain) return;
  _ringPush(event);
  _lastEventTime = performance.now();
  _intensity = Math.min(1, _intensity + 0.12);

  if (RESOLVE_EVENTS.has(event.domain)) {
    _resolveRef(event.ref ?? null);
    return;
  }

  const spec = EVENT_MAP[event.domain] ?? DEFAULT_FLOW;
  const domain = event.domain;
  if (spec.type === "fail") {
    _spawnFail(spec, event.ref ?? null, domain);
  } else {
    _spawnFlow(spec, event.ref ?? null, event.source ?? null, domain);
  }
}

// ── Catch: hit test + freeze ───────────────────────────────────────
function hitTest(canvasX, canvasY) {
  let best = null, bestDist = 16;
  for (let i = 0; i < POOL_SIZE; i++) {
    const p = _pool[i];
    if (!p.active || p.type === "ambient" || p.caught) continue;
    const dx = p.x - canvasX, dy = p.y - canvasY;
    const dist = Math.sqrt(dx * dx + dy * dy);
    if (dist < bestDist) { best = p; bestDist = dist; }
  }
  if (!best) return null;
  best.caught = true; best.vx = 0; best.vy = 0;
  best.alpha = 1; best.life = best.maxLife;
  return { x: best.x, y: best.y, domain: best.domain, source: best.source, ref: best.ref, color: best.color, _particle: best };
}

function releaseParticle(handle) {
  if (!handle?._particle) return;
  const p = handle._particle;
  p.caught = false; p.fadeOut = true; p.fadeLife = 60; p.fadeMax = 60;
}

export { init, start, stop, show, hide, ingest, resize, probe, getLanes, hitTest, releaseParticle };
