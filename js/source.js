// source.js — Pluggable data source abstraction.
//
// A source feeds events into River. The shape is always the same:
//   { domain: string, ref?: string, source?: string }
//
// Sources register via connect(). River doesn't know where data comes from.

let _ingestFn = null;

function bind(ingestFn) { _ingestFn = ingestFn; }

function emit(event) {
  if (_ingestFn && event?.domain) _ingestFn(event);
}

// ── SSE source (generic) ─────────────────────────────────────────────
function connectSSE(url, opts = {}) {
  const { headers = {}, mapEvent } = opts;
  const ac = new AbortController();

  (async () => {
    try {
      const res = await fetch(url, { headers: { Accept: "text/event-stream", ...headers }, signal: ac.signal });
      if (!res.ok || !res.body) return;
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = "", evt = "";
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        const lines = buf.split("\n"); buf = lines.pop();
        for (const line of lines) {
          if (line.startsWith("event:")) evt = line.slice(6).trim();
          else if (line.startsWith("data:")) {
            try {
              const raw = JSON.parse(line.slice(5));
              const mapped = mapEvent ? mapEvent(raw, evt) : raw;
              if (mapped) emit(mapped);
            } catch { /* skip malformed */ }
            evt = "";
          }
        }
      }
    } catch { /* stream ended or aborted */ }
  })();

  return { disconnect: () => ac.abort() };
}

// ── WebSocket source (generic) ───────────────────────────────────────
function connectWS(url, opts = {}) {
  const { mapEvent } = opts;
  const ws = new WebSocket(url);

  ws.onmessage = (e) => {
    try {
      const raw = JSON.parse(e.data);
      const mapped = mapEvent ? mapEvent(raw) : raw;
      if (mapped) emit(mapped);
    } catch { /* skip */ }
  };

  return { disconnect: () => ws.close() };
}

export { bind, emit, connectSSE, connectWS };
