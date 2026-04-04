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
| Engine | Particle system, ring buffer, catch | `js/river.js` |
| Defer | Deferred item strip, recall | `js/defer.js` |
| Probe | Self-assembling DOM overlays | `js/probe.js` |
| Source | Pluggable data source abstraction | `js/source.js` |
| Demo | Synthetic event generator | `js/river-demo.js` |
| App | Wiring, chat, intent trail | `js/app.js` |
| Style | Single CSS file | `css/surface.css` |
| Shell | Minimal HTML | `index.html` |

Changes are live on save. Nginx serves static files from `/home/ubuntu/project_river/`.

## File Size Guardrails

These are hard limits. If a file approaches the limit, extract a module.

| Type | Max lines |
|------|-----------|
| JS engine files (`river.js`, `probe.js`, `source.js`) | 400 |
| JS app file (`app.js`) | 600 |
| CSS | 600 |
| HTML | 200 |

## Event Vocabulary

River uses a generic data vocabulary. **Never use domain-specific terms** from any upstream system (no webhook, delivery, endpoint, incident, circuit_breaker, enforcement, etc.).

| Category | Events | Particle type |
|----------|--------|---------------|
| Flow | `flow.ingest`, `flow.complete`, `flow.failed`, `flow.metric`, `flow.latency` | flow / fail |
| State | `state.shift`, `state.steady` | flow |
| Alert | `alert.open`, `alert.trip`, `alert.anomaly` | fail |
| Resolution | `alert.resolved`, `alert.reset` | resolves matching fail |

New event types follow this pattern: `category.verb`. The engine maps unknown domains to a default flow particle — this is by design. River doesn't need to know every event type in advance.

## Data Source Contract

Any source that feeds River must emit events shaped as:

```
{ domain: string, ref?: string, source?: string }
```

That's it. `source.js` provides `connectSSE()` and `connectWS()` with a `mapEvent` function to transform external data into this shape. The engine never knows where data comes from.

## Invariants

These rules must never be violated.

### No upstream coupling
- River must never import from, reference, or depend on any specific upstream system.
- No API clients, no authentication flows, no system-specific endpoints.
- Data enters through `source.js` only. The engine is source-agnostic.

### Self-assembly
- The representation of data is determined by the data, not configured.
- Probe overlays choose their format (cards, summary, stats) based on event count.
- Particle appearance (color, size, behavior) is determined by the event map, not by user config.

### No configuration screens
- River does not have settings pages, configuration modals, or setup wizards.
- The surface starts empty. Data flows. You interact. That's the interface.

### Performance
- Pre-allocated object pool. No particle creates GC pressure.
- Canvas 2D only. No DOM per particle.
- Caught particles are the only state that prevents pool reclamation — release them.

### Caught particles are sacred
- A caught particle must never be reclaimed by the pool.
- A caught particle must never be moved by physics.
- Releasing a caught particle (closing its overlay) fades it out — it doesn't resume flowing.

### Deferred items are alive
- Deferred is not closed. Deferred is a third state between open and dismissed.
- Deferred items render as pulsing bubbles on the right edge — visible, colored, live.
- Clicking a deferred bubble recalls it (opens a new overlay with the original data).
- A recalled item can be re-deferred or dismissed. The cycle is unlimited.

## Naming Conventions

### Files
- Engine modules: noun (`river.js`, `probe.js`, `source.js`)
- App wiring: `app.js`
- Demo generators: `*-demo.js`
- One CSS file: `surface.css`

### Internal
- Private module state: `_prefixed`
- Pool particles: always `p`
- Ring buffer entries: always `e`
- DOM elements by id: `$(id)` shorthand

## Git

- Commit messages describe the mechanic added, not the files changed.
- One commit per mechanic. Don't bundle unrelated changes.
- Never commit generated files, build artifacts, or credentials.

## What NOT to build

These are anti-patterns for River:

- **Dashboard pages** — River is one surface, not a collection of pages
- **CRUD interfaces** — River doesn't manage data, it reveals it
- **Configuration UIs** — the chat/probe is the only interface
- **Framework dependencies** — vanilla JS, vanilla CSS, no React/Vue/Svelte
- **Build steps** — no webpack, no vite, no bundler. ES modules in the browser.
- **Backend** — River is a frontend. Data comes from sources.
