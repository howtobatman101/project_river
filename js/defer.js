// defer.js — Deferred particle strip. Items set aside but still alive.
//
// Deferred items render as pulsing bubbles pinned to the right edge of the
// canvas. Click a bubble to recall it. The strip is drawn by the river
// engine via drawStrip(ctx, width).

const RADIUS = 8;
const GAP = 28;
const X_OFFSET = 24; // from right edge

const _items = [];

function defer(data) {
  if (!data?.domain) return;
  _items.push({
    domain: data.domain, source: data.source ?? null,
    ref: data.ref ?? null, color: data.color ?? "#4A5E84",
    ts: performance.now(),
  });
}

function recall(index) {
  if (index < 0 || index >= _items.length) return null;
  return _items.splice(index, 1)[0];
}

function hitTest(canvasX, canvasY, canvasWidth) {
  if (!_items.length) return -1;
  const dx = canvasWidth - X_OFFSET;
  for (let i = 0; i < _items.length; i++) {
    const dy = 60 + i * GAP;
    const dist = Math.sqrt((canvasX - dx) ** 2 + (canvasY - dy) ** 2);
    if (dist < RADIUS + 6) return i;
  }
  return -1;
}

function count() { return _items.length; }

function drawStrip(ctx, width) {
  if (!_items.length) return;
  const now = performance.now();
  const dx = width - X_OFFSET;
  for (let i = 0; i < _items.length; i++) {
    const d = _items[i];
    const dy = 60 + i * GAP;
    const pulse = 0.5 + 0.3 * Math.sin(now * 0.003 + i * 0.8);
    // Glow
    const grd = ctx.createRadialGradient(dx, dy, RADIUS * 0.3, dx, dy, RADIUS * 2);
    grd.addColorStop(0, d.color); grd.addColorStop(1, "transparent");
    ctx.globalAlpha = pulse * 0.2;
    ctx.fillStyle = grd;
    ctx.beginPath(); ctx.arc(dx, dy, RADIUS * 2, 0, Math.PI * 2); ctx.fill();
    // Core
    ctx.globalAlpha = 0.6 + pulse * 0.4;
    ctx.fillStyle = d.color;
    ctx.beginPath(); ctx.arc(dx, dy, RADIUS, 0, Math.PI * 2); ctx.fill();
    // Ring
    ctx.globalAlpha = pulse * 0.5;
    ctx.strokeStyle = d.color; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(dx, dy, RADIUS + 3, 0, Math.PI * 2); ctx.stroke();
  }
}

export { defer, recall, hitTest, count, drawStrip };
