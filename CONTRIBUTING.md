# Contributing to River

## Architecture

Pure frontend. No build step. No bundler. No framework. Edit, save, reload.

```
js/river.js         Engine: canvas lifecycle, strand orchestration
js/strand.js        Strand + node model, bezier paths, rendering
js/probe.js         Self-assembling DOM overlays
js/defer.js         Deferred item strip
js/source.js        Data source abstraction (SSE, WebSocket)
js/duerelay-source  Duerelay SSE connector
js/river-demo.js    Synthetic event generator
js/app.js           Wiring, chat, intent trail, time-scrub
css/surface.css     Single stylesheet
index.html          Shell
```

## File Size Limits

| Type | Max lines |
|------|-----------|
| Engine files (`river.js`, `strand.js`, `probe.js`, `source.js`, `defer.js`) | 400 |
| App file (`app.js`) | 600 |
| CSS | 600 |
| HTML | 200 |

When approaching a limit, extract a new module.

## Design Principles

- **Self-assembly** — representation is determined by data, not configuration
- **No config screens** — no settings pages, modals, or wizards
- **Canvas 2D only** — no DOM per node, pre-allocated pools, no GC pressure
- **No framework dependencies** — vanilla JS, vanilla CSS, ES modules in the browser
- **No build steps** — no webpack, no vite, no bundler

## Commits

- Describe the mechanic added, not the files changed
- One commit per mechanic
- Never commit `data/`, build artifacts, or credentials

## What Doesn't Belong

- Dashboard pages, CRUD interfaces, or configuration UIs
- Framework or bundler dependencies
- New external data adapters (showcase adapters are capped)

## License

By contributing, you agree that your contributions will be licensed under the MIT License.
