# River — Development Guidelines

## What River Is

Duerelay's data interaction surface. Events flow through it. You reach in.

River renders Duerelay's webhook lifecycle — events ingested, deliveries succeeding,
retries accumulating, incidents demanding attention — as strands and nodes on a canvas.
It is not a traditional dashboard. There are no tables, no charts, no pagination.
The visual weight IS the information.

Core mechanic: **Ingest > Deliver > Notice > Pull > Focus > Defer**

## Architecture

Pure frontend. No build step. No bundler. No framework.

| Layer | What | Where |
|-------|------|-------|
| Engine | Canvas lifecycle, ring buffer, strand orchestration | `js/river.js` |
| Strand | Strand + node data model, bezier path, rendering | `js/strand.js` |
| Defer | Deferred item strip, recall | `js/defer.js` |
| Probe | Self-assembling DOM overlays | `js/probe.js` |
| Source | Pluggable data source abstraction | `js/source.js` |
| Duerelay | Duerelay SSE connector (listen + signals streams) | `js/duerelay-source.js` |
| Demo | Synthetic Duerelay event generator | `js/river-demo.js` |
| Resolver | Topic rich data fetcher (showcase) | `js/resolver.js` |
| History | Historical replay from history API | `js/history-source.js` |
| App | Wiring, chat, intent trail, time-scrub | `js/app.js` |
| Style | Single CSS file | `css/surface.css` |
| Shell | Minimal HTML | `index.html` |
| History API | Optional Node.js read-only API for time-scrub | `history-api.js` |

## Duerelay Event Vocabulary

River speaks Duerelay. These are the primary event types:

| Domain | Weight | Color | Meaning |
|--------|--------|-------|---------|
| `event.ingested` | 0.15 | blue | Webhook event admitted |
| `delivery.success` | 0.12 | green | Delivery completed successfully |
| `delivery.retrying` | 0.5 | amber | Delivery failed, retry scheduled |
| `delivery.failed` | 0.7 | red | Delivery exhausted all retries |
| `incident.opened` | 0.9 | red | Incident raised on an endpoint |
| `circuit.tripped` | 0.75 | amber | Circuit breaker activated |
| `enforcement.changed` | 0.65 | purple | Quota enforcement state changed |

Resolution events (`incident.resolved`, `circuit.reset`) fade the matching node.

### Showcase Events (adapters)

The Wikipedia and Binance adapters generate `flow.*`, `state.*`, `alert.*` events
for demonstration purposes. These use the legacy generic vocabulary and are capped —
no new external adapters should be added to River.

## Rendering Model: Strands + Nodes

### Strand
One strand per endpoint (or per data source in showcase mode). Always visible as a thin
flowing wire, even with zero events. Wave motion driven by sine-oscillating control points.

Healthy endpoints: mostly light, fast-flowing nodes.
Struggling endpoints: nodes accumulating, slowing down.
Dead endpoints: strand alive (wire waves), heavy nodes stuck on it.

### Node
A data point ON a strand. Rides parameter `t` from 0.0 (left) to 1.0 (right).
**Weight** (0-1) drives everything:

| Weight | Radius | Speed | Label | Examples |
|--------|--------|-------|-------|----------|
| 0.1-0.2 | 3-4px | full | none | event.ingested, delivery.success |
| 0.4-0.5 | 5-7px | ~70% | none | delivery.retrying |
| 0.6-0.7 | 8-10px | ~40% | domain | delivery.failed, enforcement.changed |
| 0.8-1.0 | 11-14px | ~20% | domain+ref | incident.opened, circuit.tripped |

Heavy nodes slow down. They linger, demand attention. Light nodes zip across.

### Standardized Data Structures

**Strand spec:**
```
{ id, color, baseY, amplitude, freq, phase, cp[4], nodes[], activeCount }
```

**Node spec:**
```
{ active, t, speed, weight, radius, color, alpha, domain, source, ref, caught, fadeOut, fadeLife, cx, cy, meta }
```

These structures are canonical. All new features build on them.

## Data Sources

### Primary: Duerelay SSE streams
- `/v1/control-plane/listen` — ingest events + delivery outcomes
- `/v1/signals` — incidents, circuit breakers, enforcement changes

### Showcase: External adapters
- Wikipedia EventStream (enwiki, dewiki, frwiki strands)
- Binance WebSocket (trade data strand)
- Routed through Duerelay ingest for persistence

### Demo: Synthetic generator
- `river-demo.js` simulates the full Duerelay delivery lifecycle
- Default mode when no connection config is provided

## Connection

River connects to a Duerelay instance via `window.__RIVER_CONFIG`:

```js
window.__RIVER_CONFIG = {
  endpointId: "your-endpoint-uuid",  // or sourceId
  key: "drk_your_api_key",           // scope: listen
};
```

This can be injected by a reverse proxy, set in a script tag, or passed as URL params
(`?endpoint_id=...&key=...`).

## File Size Guardrails

Hard limits. Extract a module when approaching.

| Type | Max lines |
|------|-----------|
| JS engine files (`river.js`, `strand.js`, `probe.js`, `source.js`, `defer.js`) | 400 |
| JS app file (`app.js`) | 600 |
| CSS | 600 |
| HTML | 200 |

## Invariants

### Self-assembly
- Representation determined by data, not configuration.
- Probe overlays choose format by event count.
- Node appearance driven by weight from EVENT_MAP.

### No configuration screens
- No settings pages, modals, or wizards.
- The surface starts in demo mode. Connect to Duerelay for live data.

### Performance
- Pre-allocated node pools (per strand). No GC pressure.
- Canvas 2D only. No DOM per node.
- Caught nodes are the only state that prevents pool reclamation.

### Caught nodes are sacred
- A caught node must never be reclaimed by the pool.
- A caught node rides its strand's wave but does not advance in `t`.
- Releasing a caught node fades it out.

### Deferred items are alive
- Third state between open and dismissed.
- Pulsing bubbles on the right edge.
- Recall/defer cycle is unlimited.

### Strands are always alive
- A strand is always visible, even with zero nodes.
- The wire's wave motion is the "alive" signal.
- Strands auto-create when a new source/endpoint is seen. Lanes rebalance vertically.

## Naming Conventions

### Files
- Engine modules: noun (`river.js`, `strand.js`, `probe.js`, `source.js`)
- App wiring: `app.js`
- Duerelay connector: `duerelay-source.js`
- Demo generator: `river-demo.js`
- One CSS file: `surface.css`

### Internal
- Private module state: `_prefixed`
- Strand nodes: always `n`
- Ring buffer entries: always `e`
- DOM elements by id: `$(id)` shorthand

## Git

- Commit messages describe the mechanic added, not the files changed.
- One commit per mechanic.
- Never commit generated files, build artifacts, credentials, or the `data/` directory.

## What NOT to build

- **Dashboard pages** — River is one surface, not a collection of pages
- **CRUD interfaces** — River doesn't manage data, it reveals it
- **Configuration UIs** — the chat/probe is the only interface
- **Framework dependencies** — vanilla JS, vanilla CSS, no React/Vue/Svelte
- **Build steps** — no webpack, no vite, no bundler. ES modules in the browser.
- **New external adapters** — showcase adapters (Wikipedia, Binance) are capped
