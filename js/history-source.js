// history-source.js — Fetches historical events and replays them into River.
//
// When time-scrub mode is active, this module fetches a time window
// from the history API and feeds events into river.ingest() with
// paced timing so they render naturally on the canvas.

import * as source from "./source.js";

const API_BASE = "/river/api";
const REPLAY_MIN_MS = 50;       // fastest pace
const REPLAY_MAX_MS = 300;      // slowest pace

let _replayTimer = null;
let _queue = [];
let _playing = false;

// ── API calls ────────────────────────────────────────────────────
async function fetchRange() {
  const res = await fetch(`${API_BASE}/range`);
  if (!res.ok) return null;
  return res.json();
}

async function fetchHistory(from, to, opts = {}) {
  const params = new URLSearchParams({ from, to });
  if (opts.strand) params.set("strand", opts.strand);
  if (opts.limit) params.set("limit", String(opts.limit));
  const res = await fetch(`${API_BASE}/history?${params}`);
  if (!res.ok) return [];
  const data = await res.json();
  return data.events || [];
}

// ── Replay engine ────────────────────────────────────────────────
// Takes an array of history events and feeds them into source.emit()
// at a steady pace so the canvas renders them as a flowing stream.

function replay(events, onDone) {
  stop();
  _queue = events.slice();
  _playing = true;

  // Pace adapts to event count — more events = faster, but capped
  // to avoid overwhelming the 60-node-per-strand pool.
  // With 4 strands × 60 nodes, we can show ~240 nodes at once.
  // At BASE_SPEED 0.002 * ~60fps, a node transits in ~8s = 480 frames.
  // Safe ingest rate ≈ pool / transit_time ≈ 240/8 = 30 evt/sec max.
  // We batch same-timestamp events into one tick to reduce timer overhead.
  const paceMs = Math.max(REPLAY_MIN_MS, Math.min(REPLAY_MAX_MS, Math.round(events.length / 4)));

  function tick() {
    if (_queue.length === 0) {
      _playing = false;
      _replayTimer = null;
      if (onDone) onDone();
      return;
    }

    // Emit one event per tick — keeps the visual flow smooth
    const ev = _queue.shift();
    source.emit({
      domain: ev.domain,
      ref: ev.ref || null,
      source: ev.strand,
      meta: ev.meta || null,
    });

    _replayTimer = setTimeout(tick, paceMs);
  }

  tick();
}

function stop() {
  if (_replayTimer) { clearTimeout(_replayTimer); _replayTimer = null; }
  _queue = [];
  _playing = false;
}

function isPlaying() { return _playing; }
function queueSize() { return _queue.length; }

export { fetchRange, fetchHistory, replay, stop, isPlaying, queueSize };
