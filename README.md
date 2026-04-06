# River

Duerelay's data interaction surface. Not a dashboard — a surface where webhook lifecycle data reveals its own structure.

Events flow left to right as nodes on strands. Light nodes zip across (successful deliveries). Heavy nodes linger (failures, incidents). You reach in.

## Quick Start

Open `index.html` in a browser. River starts in demo mode — synthetic Duerelay events flowing across three endpoint strands.

To connect to a live Duerelay instance, set the connection config before the page loads:

```html
<script>
  window.__RIVER_CONFIG = {
    endpointId: "your-endpoint-uuid",
    key: "drk_your_api_key"  // scope: listen
  };
</script>
```

Or pass as URL params: `?endpoint_id=...&key=...`

## What You See

| Visual | Meaning |
|--------|---------|
| Light blue node, fast | Event ingested |
| Light green node, fast | Delivery succeeded |
| Amber node, medium speed | Delivery retrying |
| Red node, slow and heavy | Delivery failed |
| Large red node, anchored | Incident opened |
| Large amber node, anchored | Circuit breaker tripped |

Strands represent endpoints. A healthy endpoint has mostly light, fast-flowing nodes. A struggling endpoint accumulates heavy, slow nodes. A dead endpoint's strand still waves — the wire is alive — but heavy nodes sit on it.

## Interaction

- **Click a node** to catch it — freezes in place, shows details
- **Defer** a caught node — moves to pulsing bubble strip on the right edge
- **Recall** a deferred bubble — click to re-open
- **Cmd+K** opens the chat probe
- **Probe commands**: `show lane 1`, `catch last 5s`, `inspect payments-webhook`
- **Time-scrub**: drag the timebar to replay historical events (requires history API)

## Architecture

Zero dependencies. Zero build step. Pure vanilla JS + Canvas 2D.

```
index.html          Shell (< 200 lines)
css/surface.css     Single stylesheet
js/river.js         Engine: canvas lifecycle, strand orchestration
js/strand.js        Strand + node model, bezier paths, rendering
js/probe.js         Self-assembling DOM overlays
js/defer.js         Deferred item strip
js/source.js        Data source abstraction (SSE, WebSocket)
js/duerelay-source  Duerelay connector (listen + signals streams)
js/river-demo.js    Synthetic event generator
js/app.js           Wiring, chat, intent trail, time-scrub
```

## Optional: History API

For time-scrub (historical replay), run the history API:

```bash
npm install
node history-api.js
```

Requires a SQLite database at `data/history.db` with an `events` table. The API is read-only.

## License

MIT
