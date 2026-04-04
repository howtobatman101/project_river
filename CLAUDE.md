# River — Development Guidelines

## What River Is

A self-assembling data surface. Data flows through it. You reach in.

River is **not** a dashboard, not a BI tool, not a monitoring product.
It is a surface where data reveals its own structure through interaction.

Core mechanic: **Assembly > Notice > Pull > Focus > Defer**

## Architecture

Pure frontend. No build step. No bundler. No framework.

| Layer | What | Where |
|-------|------|-------|
| Engine | Canvas lifecycle, ring buffer, strand orchestration | `js/river.js` |
| Strand | Strand + node data model, bezier path, rendering | `js/strand.js` |
| Defer | Deferred item strip, recall | `js/defer.js` |
| Probe | Self-assembling DOM overlays | `js/probe.js` |
| Source | Pluggable data source abstraction | `js/source.js` |
| Demo | Synthetic event generator | `js/river-demo.js` |
| App | Wiring, chat, intent trail | `js/app.js` |
| Style | Single CSS file | `css/surface.css` |
| Shell | Minimal HTML | `index.html` |

Changes are live on save. Nginx serves static files from `/home/ubuntu/project_river/`.

## Rendering Model: Strands + Nodes

River renders data as **strands** (continuous bezier curves) with **nodes** (data points riding the strand).

### Strand
One strand per data source. Always visible as a thin flowing wire, even with zero events. Wave motion driven by sine-oscillating control points. Color assigned from palette on creation.

### Node
A data point ON a strand. Rides parameter `t` from 0.0 (left) to 1.0 (right). **Weight** (0-1) drives everything:

| Weight | Radius | Speed | Label | Examples |
|--------|--------|-------|-------|----------|
| 0.1-0.2 | 3-4px | full | none | flow.metric, flow.complete |
| 0.4-0.5 | 5-7px | ~70% | none | flow.failed, state.shift |
| 0.6-0.7 | 8-10px | ~40% | domain | alert.trip, alert.anomaly |
| 0.8-1.0 | 11-14px | ~20% | domain+ref | alert.open |

Heavy nodes slow down — mass creates inertia. They linger, demand attention. Light nodes zip across.

### Standardized Data Structures

**Strand spec:**
```
{ id, color, baseY, amplitude, freq, phase, cp[4], nodes[], activeCount }
```

**Node spec:**
```
{ active, t, speed, weight, radius, color, alpha, domain, source, ref, caught, fadeOut, fadeLife, cx, cy }
```

These structures are canonical. All new features build on them — never reinvent.

## File Size Guardrails

Hard limits. Extract a module when approaching.

| Type | Max lines |
|------|-----------|
| JS engine files (`river.js`, `strand.js`, `probe.js`, `source.js`, `defer.js`) | 400 |
| JS app file (`app.js`) | 600 |
| CSS | 600 |
| HTML | 200 |

## Event Vocabulary

Generic data vocabulary. **Never use domain-specific terms** from any upstream system.

| Category | Events | Node behavior |
|----------|--------|---------------|
| Flow | `flow.ingest`, `flow.complete`, `flow.failed`, `flow.metric`, `flow.latency` | flow / fail |
| State | `state.shift`, `state.steady` | flow |
| Alert | `alert.open`, `alert.trip`, `alert.anomaly` | fail (heavy, slow) |
| Resolution | `alert.resolved`, `alert.reset` | fades matching fail node |

New event types: `category.verb`. Unknown domains map to default flow node.

## Data Source Contract

```
{ domain: string, ref?: string, source?: string }
```

`source.js` provides `connectSSE()` and `connectWS()` with `mapEvent` transform. The engine never knows where data comes from.

## Invariants

### No upstream coupling
- Never import from or depend on any specific upstream system.
- Data enters through `source.js` only.

### Self-assembly
- Representation determined by data, not configuration.
- Probe overlays choose format by event count.
- Node appearance driven by weight from EVENT_MAP.

### No configuration screens
- No settings pages, modals, or wizards.
- The surface starts empty. Data flows. You interact.

### Performance
- Pre-allocated node pools (per strand). No GC pressure.
- Canvas 2D only. No DOM per node.
- Caught nodes are the only state that prevents pool reclamation.

### Caught nodes are sacred
- A caught node must never be reclaimed by the pool.
- A caught node rides its strand's wave but does not advance in `t`.
- Releasing a caught node fades it out — it doesn't resume flowing.

### Deferred items are alive
- Third state between open and dismissed.
- Pulsing bubbles on the right edge — visible, colored, live.
- Recall → re-defer cycle is unlimited.

### Strands are always alive
- A strand is always visible, even with zero nodes.
- The wire's wave motion is the "alive" signal. No ambient particles needed.
- Strands auto-create when a new source is seen. Lanes rebalance vertically.

## Naming Conventions

### Files
- Engine modules: noun (`river.js`, `strand.js`, `probe.js`, `source.js`)
- App wiring: `app.js`
- Demo generators: `*-demo.js`
- One CSS file: `surface.css`

### Internal
- Private module state: `_prefixed`
- Strand nodes: always `n`
- Ring buffer entries: always `e`
- DOM elements by id: `$(id)` shorthand

## Git

- Commit messages describe the mechanic added, not the files changed.
- One commit per mechanic. Don't bundle unrelated changes.
- Never commit generated files, build artifacts, or credentials.

## What NOT to build

- **Dashboard pages** — River is one surface, not a collection of pages
- **CRUD interfaces** — River doesn't manage data, it reveals it
- **Configuration UIs** — the chat/probe is the only interface
- **Framework dependencies** — vanilla JS, vanilla CSS, no React/Vue/Svelte
- **Build steps** — no webpack, no vite, no bundler. ES modules in the browser.
- **Backend** — River is a frontend. Data comes from sources.
