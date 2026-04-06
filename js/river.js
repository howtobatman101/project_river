// river.js — Engine orchestrator: canvas lifecycle, ring buffer, strand management.
import * as Strand from "./strand.js";
import * as deferStrip from "./defer.js";

const RING_SIZE = 500;

const EVENT_MAP = {
  // Delivery lifecycle — the core Duerelay story
  "event.ingested":       { color: "#1F5EFF", weight: 0.15 },
  "delivery.success":     { color: "#22c55e", weight: 0.12 },
  "delivery.retrying":    { color: "#b07d2a", weight: 0.5  },
  "delivery.failed":      { color: "#ff3c6e", weight: 0.7  },

  // System signals — heavy, demand attention
  "incident.opened":      { color: "#ff3c6e", weight: 0.9  },
  "circuit.tripped":      { color: "#b07d2a", weight: 0.75 },
  "enforcement.changed":  { color: "#7b4fff", weight: 0.65 },

  // Legacy/showcase adapter events (Wikipedia, Binance)
  "flow.ingest":   { color: "#1F5EFF", weight: 0.15 },
  "flow.complete": { color: "#22c55e", weight: 0.1  },
  "flow.failed":   { color: "#ff3c6e", weight: 0.5  },
  "flow.metric":   { color: "#1F5EFF", weight: 0.12 },
  "flow.latency":  { color: "#7b4fff", weight: 0.15 },
  "state.shift":   { color: "#b07d2a", weight: 0.4  },
  "state.steady":  { color: "#4A5E84", weight: 0.1  },
  "alert.open":    { color: "#ff3c6e", weight: 0.85 },
  "alert.trip":    { color: "#b07d2a", weight: 0.65 },
  "alert.anomaly": { color: "#ff3c6e", weight: 0.7  },
};

const RESOLVE_EVENTS = new Set(["alert.resolved", "alert.reset", "incident.resolved", "circuit.reset"]);
const DEFAULT_SPEC = { color: "#4A5E84", weight: 0.12 };

// Strand color palette — assigned round-robin to new sources
const STRAND_COLORS = ["#1F5EFF", "#22c55e", "#7b4fff", "#b07d2a", "#ff3c6e", "#4A9EFF", "#e6a627", "#33d1a0"];
let _colorIdx = 0;

let _canvas = null, _ctx = null, _raf = null;
let _alive = false, _visible = false;
let _lastEventTime = 0, _intensity = 0;
let _width = 0, _height = 0, _observer = null;

// ── Strands ───────────────────────────────────────────────────────
const _strands = new Map();
let _strandCount = 0;

function _ensureStrand(sourceId) {
  const id = sourceId || "_default";
  if (_strands.has(id)) return _strands.get(id);
  const color = STRAND_COLORS[_colorIdx % STRAND_COLORS.length];
  _colorIdx++;
  const laneH = _height / (_strandCount + 1);
  const baseY = laneH * (_strandCount + 1) / 2;
  const s = Strand.createStrand(id, color, baseY, _width);
  _strands.set(id, s);
  _strandCount++;
  _rebalanceLanes();
  return s;
}

function clearStrands() {
  _strands.clear();
  _strandCount = 0;
  _colorIdx = 0;
}

function _rebalanceLanes() {
  const count = _strands.size;
  if (!count || _height <= 0) return;
  let i = 0;
  for (const [, s] of _strands) {
    s.baseY = _height * (i + 0.5) / count;
    i++;
  }
}

// ── Ring buffer ───────────────────────────────────────────────────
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

function getLanes() {
  const m = new Map();
  let i = 0;
  for (const [id] of _strands) { m.set(id, i); i++; }
  return m;
}

// ── Canvas lifecycle ──────────────────────────────────────────────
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
  _rebalanceLanes();
}

function init(canvas) {
  if (!canvas) return;
  _canvas = canvas;
  _ctx = canvas.getContext("2d");
  resize();
  _observer = new ResizeObserver(() => resize());
  _observer.observe(canvas.parentElement ?? canvas);
}

function _ensureDimensions() {
  if (_width > 0 && _height > 0) return true;
  resize();
  return _width > 0 && _height > 0;
}

// ── Update loop ───────────────────────────────────────────────────
function _update() {
  const now = performance.now();
  _intensity = Math.max(0, _intensity - 0.004);
  for (const [, s] of _strands) {
    Strand.updatePath(s, now, _width);
    Strand.updateNodes(s);
  }
}

// ── Draw loop ─────────────────────────────────────────────────────
function _draw() {
  _ctx.clearRect(0, 0, _width, _height);
  for (const [, s] of _strands) {
    Strand.drawStrand(_ctx, s, _intensity);
  }
  deferStrip.drawStrip(_ctx, _width);
  _ctx.globalAlpha = 1;
}

function _frame() {
  if (!_visible) return;
  _update();
  _draw();
  _raf = requestAnimationFrame(_frame);
}

function _cancelRaf() { if (_raf) { cancelAnimationFrame(_raf); _raf = null; } }

// ── Lifecycle ─────────────────────────────────────────────────────
import * as demo from "./river-demo.js";

function start(demoMode) {
  if (!_alive) {
    _alive = true;
    _lastEventTime = performance.now();
    if (demoMode) demo.start(ingest);
  }
  if (!_visible) {
    _visible = true;
    resize();
    _raf = requestAnimationFrame(_frame);
  }
}

function show() {
  if (!_alive || _visible) return;
  _visible = true; resize(); _raf = requestAnimationFrame(_frame);
}

function hide() { _visible = false; _cancelRaf(); }

function stop() {
  _alive = false; _visible = false; _cancelRaf();
  demo.stop();
}

// ── Ingest ────────────────────────────────────────────────────────
function ingest(event) {
  if (!_alive || !event?.domain) return;
  _ringPush(event);
  _lastEventTime = performance.now();
  _intensity = Math.min(1, _intensity + 0.12);

  if (RESOLVE_EVENTS.has(event.domain)) {
    for (const [, s] of _strands) Strand.resolveRef(s, event.ref ?? null);
    return;
  }

  if (!_ensureDimensions()) return;
  const spec = EVENT_MAP[event.domain] ?? DEFAULT_SPEC;
  const strand = _ensureStrand(event.source);
  Strand.spawnNode(strand, event, spec.weight, spec.color);
}

// ── Catch mechanic ────────────────────────────────────────────────
function hitTest(canvasX, canvasY) {
  let best = null, bestDist = 20;
  for (const [, s] of _strands) {
    const hit = Strand.hitTestNode(s, canvasX, canvasY, bestDist);
    if (hit) { best = hit.node; bestDist = hit.dist; }
  }
  if (!best) return null;
  Strand.freezeNode(best);
  return { x: best.cx, y: best.cy, domain: best.domain, source: best.source, ref: best.ref, meta: best.meta, color: best.color, _particle: best };
}

function releaseParticle(handle) {
  if (!handle?._particle) return;
  Strand.releaseNode(handle._particle);
}

function deferParticle(handle) {
  if (!handle?._particle) return;
  const n = handle._particle;
  deferStrip.defer({ domain: n.domain, source: n.source, ref: n.ref, color: n.color });
  n.active = false; n.caught = false;
  // Find strand and decrement count
  for (const [, s] of _strands) {
    if (s.nodes.includes(n)) { s.activeCount--; break; }
  }
}

function deferData(data) { deferStrip.defer(data); }
function hitTestDeferred(x, y) { return deferStrip.hitTest(x, y, _width); }
function recallDeferred(i) { return deferStrip.recall(i); }

export { init, start, stop, show, hide, ingest, resize, probe, getLanes, clearStrands,
  hitTest, releaseParticle, deferParticle, deferData, hitTestDeferred, recallDeferred };
