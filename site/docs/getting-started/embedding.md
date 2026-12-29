---
title: Embedding it
description: Install the package, copy its files into your own site, unlock the page.
order: 10
---

LiveAudit is **self-hosted**. There is no CDN, and that is a decision rather than an
omission: a centrally hosted script would make someone else's domain a permanent dependency
of every site that embeds it — a poor trade for a tool you need occasionally.

## Install

```bash
npm install @casoon/liveaudit
```

The package holds files that belong next to each other:

- `inspector.js` — 25 kB gzipped, the collector, the API and the inspector layer
- `a11y_wasm_bg.wasm` — 203 kB gzipped, the rule engine
- `testmode.js` — 2 kB gzipped, the test-mode switches, loaded on first use
- `weight.js` and `page_resources_wasm_bg.wasm` — 4 kB and 23 kB gzipped, the page weight
  details, loaded when that section is opened
- `visual.js` and `visual_wasm_bg.wasm` — 5 kB and 100 kB gzipped, the visual check, loaded
  on first use

Building from this repository gives the same files in `dist/` (`pnpm install`, then
`pnpm build`). The build enforces a size budget per file and fails when it is exceeded (26 kB
for `inspector.js`, 210 kB for the rule engine). A budget that is only reported is not a budget.

## Serve

Copy them into your own site as part of your build, keeping them side by side — `inspector.js`
resolves everything it loads relative to itself:

```bash
mkdir -p public/vendor/liveaudit
cp node_modules/@casoon/liveaudit/*.js node_modules/@casoon/liveaudit/*.wasm public/vendor/liveaudit/
```

```html
<script type="module" src="/vendor/liveaudit/inspector.js"></script>
```

## Unlock

**Nothing happens until you say so.** Without the flag the script registers nothing, creates
no global object and loads no WebAssembly; on a production page the cost is downloading and
parsing the bundle.

```
https://example.com/page?liveaudit
```

`LiveAudit.remember()` keeps it unlocked for that origin, `LiveAudit.forget()` undoes it, and
`?liveaudit=0` overrides a remembered unlock for a single visit without clearing it.

There is deliberately no host allowlist. Restricting the tool to localhost and staging would
remove the one case it exists for: inspecting where the page actually runs.

## Content Security Policy

Instantiating WebAssembly needs `wasm-unsafe-eval`:

```
Content-Security-Policy: script-src 'self' 'wasm-unsafe-eval'
```

Without it, `init()` throws an error that names the missing directive, with the original
failure attached as `cause`. Browsers report this differently — a `CompileError` here, a
`TypeError` there — and none of them says "CSP" on its own.

No hash for styles is needed: the layer adopts its stylesheet through `adoptedStyleSheets`
rather than a `<style>` element, so a strict `style-src 'self'` does not block it, and nothing
in your policy has to change when LiveAudit is updated.
