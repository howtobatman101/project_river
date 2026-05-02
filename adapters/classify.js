// classify.js — Event classification via Ollama LLM + rule-based fallback.
//
// Contract: classify(text, hints) → { category, severity, entities }
// Categories: routine (0.0-0.2), update (0.2-0.4), notable (0.4-0.6),
//             alert (0.6-0.8), crisis (0.8-1.0)

import { CONFIG } from "./config.js";
import { createQueue } from "./util/queue.js";

const PROMPT = `You are a news event classifier. Given a text, classify it and extract entities.

Categories (with severity ranges):
- routine: 0.0-0.2 (normal expected activity)
- update: 0.2-0.4 (notable change worth recording)
- notable: 0.4-0.6 (significant, deserves attention)
- alert: 0.6-0.8 (important, requires awareness)
- crisis: 0.8-1.0 (critical, demands immediate attention)

Examples:
"Fixed typo in introduction" → {"category":"routine","severity":0.05,"entities":[]}
"Added section on climate impacts in Southeast Asia" → {"category":"update","severity":0.3,"entities":["climate change","Southeast Asia"]}
"Reverted vandalism on 2024 presidential election" → {"category":"alert","severity":0.65,"entities":["2024 presidential election"]}
"Article about major earthquake in Turkey created" → {"category":"crisis","severity":0.85,"entities":["earthquake","Turkey"]}
"Updated population statistics for Berlin" → {"category":"routine","severity":0.15,"entities":["Berlin"]}

Classify this:
"TEXT_PLACEHOLDER"

JSON only:`;

const CLAMP = {
  routine: [0.0, 0.2],
  update:  [0.2, 0.4],
  notable: [0.4, 0.6],
  alert:   [0.6, 0.8],
  crisis:  [0.8, 1.0],
};

const FALLBACK = { category: "routine", severity: 0.1, entities: [] };

const _queue = createQueue(CONFIG.CLASSIFY_CONCURRENCY, CONFIG.CLASSIFY_QUEUE_MAX);

// ── LLM classification ──────────────────────────────────────────
async function _callOllama(text) {
  const prompt = PROMPT.replace("TEXT_PLACEHOLDER", text.slice(0, 300).replace(/"/g, '\\"'));
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), CONFIG.CLASSIFY_TIMEOUT_MS);

  try {
    const res = await fetch(`${CONFIG.OLLAMA_URL}/api/generate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: CONFIG.OLLAMA_MODEL, prompt, stream: false, format: "json" }),
      signal: ac.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return null;
    const data = await res.json();
    const raw = data.response || "";
    // Extract JSON from response
    const match = raw.match(/\{[\s\S]*\}/);
    if (!match) return null;
    return JSON.parse(match[0]);
  } catch {
    clearTimeout(timer);
    return null;
  }
}

function _clamp(result) {
  const cat = result.category;
  const range = CLAMP[cat];
  if (!range) return FALLBACK;
  const severity = Math.max(range[0], Math.min(range[1], result.severity ?? range[0]));
  const entities = Array.isArray(result.entities) ? result.entities.slice(0, 3).map(String) : [];
  return { category: cat, severity, entities };
}

// ── Public API ──────────────────────────────────────────────────

async function classifyLLM(text) {
  const raw = await _callOllama(text);
  if (!raw || !raw.category) return FALLBACK;
  return _clamp(raw);
}

function classifyRule(category, severity, entities = []) {
  return _clamp({ category, severity, entities });
}

function enqueue(asyncFn) {
  return _queue.push(asyncFn);
}

function queueStats() {
  return _queue.stats();
}

// ── Warmup ───────────────────────────────────────────���──────────
async function warmup() {
  try {
    await _callOllama("warmup ping");
  } catch { /* ignore */ }
}

export { classifyLLM, classifyRule, enqueue, queueStats, warmup };
