// strand.js — Strand + node model, bezier path, rendering.
//
// A strand is a continuous bezier curve — one per data source.
// Nodes are data points ON the strand, riding parameter t (0→1).
// Weight drives radius, drag, and label visibility.

const NODE_POOL = 120;
const BASE_RADIUS = 3;
const MAX_RADIUS = 14;
const BASE_SPEED = 0.002;     // t units per frame (~8s transit at 60fps)
const DRAG_FACTOR = 0.7;      // heavy nodes move at speed * (1 - weight * DRAG)
const LABEL_THRESHOLD = 0.5;  // weight above which label is drawn
const STRAND_WIDTH = 1.5;     // base wire thickness
const STRAND_ALPHA = 0.4;     // wire opacity
const CP_SPREAD = 1.2;        // phase spread between control points

// ── Bezier math ───────────────────────────────────────────────────
function bezierPoint(cp, t) {
  const u = 1 - t;
  const uu = u * u, uuu = uu * u;
  const tt = t * t, ttt = tt * t;
  return {
    x: uuu * cp[0].x + 3 * uu * t * cp[1].x + 3 * u * tt * cp[2].x + ttt * cp[3].x,
    y: uuu * cp[0].y + 3 * uu * t * cp[1].y + 3 * u * tt * cp[2].y + ttt * cp[3].y,
  };
}

// ── Node factory ──────────────────────────────────────────────────
function _createNode() {
  return {
    active: false, t: 0, speed: BASE_SPEED,
    weight: 0, radius: BASE_RADIUS, color: "#fff", alpha: 1,
    domain: null, source: null, ref: null, meta: null,
    caught: false, fadeOut: false, fadeLife: 0, fadeMax: 0,
    cx: 0, cy: 0,
  };
}

// ── Strand creation ───────────────────────────────────────────────
function createStrand(id, color, baseY, width) {
  const nodes = [];
  for (let i = 0; i < NODE_POOL; i++) nodes.push(_createNode());
  return {
    id,
    color,
    baseY,
    amplitude: 15 + Math.random() * 15,   // 15-30px wave
    freq: 0.008 + Math.random() * 0.007,   // 0.008-0.015
    phase: Math.random() * Math.PI * 2,
    cp: [
      { x: 0, y: baseY },
      { x: width * 0.33, y: baseY },
      { x: width * 0.66, y: baseY },
      { x: width, y: baseY },
    ],
    nodes,
    activeCount: 0,
  };
}

// ── Path update (recompute control points each frame) ─────────────
function updatePath(strand, time, width) {
  const { baseY, amplitude, freq, phase } = strand;
  const t = time * 0.001; // ms → seconds
  for (let i = 0; i < 4; i++) {
    strand.cp[i].x = (i / 3) * width;
    strand.cp[i].y = baseY + amplitude * Math.sin(t * freq * 60 + phase + i * CP_SPREAD);
  }
}

// ── Node acquisition ──────────────────────────────────────────────
function _acquireNode(strand) {
  for (let i = 0; i < NODE_POOL; i++) {
    if (!strand.nodes[i].active) return strand.nodes[i];
  }
  // Pool full — reclaim oldest non-caught node
  let oldest = null, oldestT = -1;
  for (let i = 0; i < NODE_POOL; i++) {
    const n = strand.nodes[i];
    if (n.active && !n.caught && n.t > oldestT) { oldest = n; oldestT = n.t; }
  }
  if (oldest) { oldest.active = false; strand.activeCount--; return oldest; }
  return null;
}

// ── Spawn a node on the strand ────────────────────────────────────
function spawnNode(strand, event, weight, color) {
  const n = _acquireNode(strand);
  if (!n) return null;
  n.active = true;
  n.t = 0;
  n.speed = BASE_SPEED;
  n.weight = weight;
  n.radius = BASE_RADIUS + weight * (MAX_RADIUS - BASE_RADIUS);
  n.color = color;
  n.alpha = 0.7 + weight * 0.3;
  n.domain = event.domain ?? null;
  n.source = event.source ?? null;
  n.ref = event.ref ?? null;
  n.meta = event.meta ?? null;
  n.caught = false;
  n.fadeOut = false;
  n.fadeLife = 0;
  n.cx = 0; n.cy = 0;
  strand.activeCount++;
  return n;
}

// ── Update all nodes on a strand ──────────────────────────────────
function updateNodes(strand) {
  for (let i = 0; i < NODE_POOL; i++) {
    const n = strand.nodes[i];
    if (!n.active) continue;
    if (n.caught) {
      // Recompute position (strand moves, caught node rides it)
      const pos = bezierPoint(strand.cp, n.t);
      n.cx = pos.x; n.cy = pos.y;
      continue;
    }
    // Fade out
    if (n.fadeOut) {
      n.fadeLife--;
      n.alpha = Math.max(0, (n.fadeLife / n.fadeMax) * 0.9);
      if (n.fadeLife <= 0) { n.active = false; strand.activeCount--; continue; }
    }
    // Advance along strand — weight creates drag
    n.t += n.speed * (1 - n.weight * DRAG_FACTOR);
    // Off the end
    if (n.t > 1.0) { n.active = false; strand.activeCount--; continue; }
    // Compute canvas position
    const pos = bezierPoint(strand.cp, n.t);
    n.cx = pos.x; n.cy = pos.y;
    // Fade in at start
    if (!n.fadeOut && n.t < 0.05) {
      n.alpha = (n.t / 0.05) * (0.7 + n.weight * 0.3);
    }
    // Fade out near end
    if (!n.fadeOut && n.t > 0.85) {
      n.alpha = ((1 - n.t) / 0.15) * (0.7 + n.weight * 0.3);
    }
  }
}

// ── Draw strand + nodes ───────────────────────────────────────────
function drawStrand(ctx, strand, intensity) {
  const { cp, color, nodes } = strand;
  // Wire
  ctx.beginPath();
  ctx.moveTo(cp[0].x, cp[0].y);
  ctx.bezierCurveTo(cp[1].x, cp[1].y, cp[2].x, cp[2].y, cp[3].x, cp[3].y);
  ctx.strokeStyle = color;
  ctx.globalAlpha = STRAND_ALPHA + intensity * 0.15;
  ctx.lineWidth = STRAND_WIDTH + intensity * 0.5;
  ctx.stroke();

  // Nodes
  const now = performance.now();
  for (let i = 0; i < NODE_POOL; i++) {
    const n = nodes[i];
    if (!n.active) continue;

    // Glow for heavy nodes
    if (n.weight > 0.4 && !n.fadeOut) {
      const gr = ctx.createRadialGradient(n.cx, n.cy, n.radius * 0.3, n.cx, n.cy, n.radius * 2.5);
      gr.addColorStop(0, n.color);
      gr.addColorStop(1, "transparent");
      ctx.globalAlpha = n.alpha * 0.2;
      ctx.fillStyle = gr;
      ctx.beginPath();
      ctx.arc(n.cx, n.cy, n.radius * 2.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // Core circle
    ctx.globalAlpha = n.alpha;
    ctx.fillStyle = n.color;
    ctx.beginPath();
    ctx.arc(n.cx, n.cy, n.radius, 0, Math.PI * 2);
    ctx.fill();

    // Label for heavy nodes
    if (n.weight >= LABEL_THRESHOLD && !n.fadeOut) {
      ctx.globalAlpha = n.alpha * 0.8;
      ctx.fillStyle = "#c8d8f0";
      ctx.font = "10px 'Space Mono', monospace";
      ctx.fillText(n.domain || "", n.cx + n.radius + 4, n.cy + 3);
      if (n.weight >= 0.7 && n.ref) {
        ctx.globalAlpha = n.alpha * 0.5;
        ctx.font = "8px 'Space Mono', monospace";
        ctx.fillText(n.ref, n.cx + n.radius + 4, n.cy + 14);
      }
    }

    // Caught: pulsing ring
    if (n.caught) {
      const pulse = 0.6 + 0.4 * Math.sin(now * 0.004);
      ctx.globalAlpha = pulse;
      ctx.strokeStyle = n.color;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(n.cx, n.cy, n.radius + 6, 0, Math.PI * 2);
      ctx.stroke();
      const grd = ctx.createRadialGradient(n.cx, n.cy, n.radius, n.cx, n.cy, n.radius + 12);
      grd.addColorStop(0, n.color);
      grd.addColorStop(1, "transparent");
      ctx.globalAlpha = pulse * 0.15;
      ctx.fillStyle = grd;
      ctx.beginPath();
      ctx.arc(n.cx, n.cy, n.radius + 12, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

// ── Hit test: find nearest node to click ──────────────────────────
function hitTestNode(strand, x, y, maxDist) {
  let best = null, bestDist = maxDist;
  for (let i = 0; i < NODE_POOL; i++) {
    const n = strand.nodes[i];
    if (!n.active || n.caught) continue;
    const dx = n.cx - x, dy = n.cy - y;
    const dist = Math.sqrt(dx * dx + dy * dy);
    if (dist < bestDist) { best = n; bestDist = dist; }
  }
  return best ? { node: best, dist: bestDist } : null;
}

// ── Freeze / release ──────────────────────────────────────────────
function freezeNode(node) {
  node.caught = true;
  node.alpha = 1;
}

function releaseNode(node) {
  node.caught = false;
  node.fadeOut = true;
  node.fadeLife = 60;
  node.fadeMax = 60;
}

// ── Resolve: fade matching fail nodes ─────────────────────────────
function resolveRef(strand, ref) {
  if (!ref) return;
  for (let i = 0; i < NODE_POOL; i++) {
    const n = strand.nodes[i];
    if (n.active && !n.caught && !n.fadeOut && n.ref === ref) {
      n.fadeOut = true; n.fadeLife = 120; n.fadeMax = 120;
    }
  }
}

export {
  createStrand, updatePath, spawnNode, updateNodes, drawStrand,
  hitTestNode, freezeNode, releaseNode, resolveRef, bezierPoint,
};
