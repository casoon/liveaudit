# Changelog

All notable changes to this repository are listed here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/). The published `@casoon/liveaudit`
package keeps its own release history in [npm/CHANGELOG.md](npm/CHANGELOG.md).

## [Unreleased]

### Added

- **Page weight:** other origins are broken down by category and provider, with unknown hosts listed as unknown, and
  scripts and stylesheets in `<head>` that block rendering are named. If the classification cannot load, the section
  says "Not checked".
- **Visual check:** `visual: true | { screenshot, locale }` in `scan`/`show`/`watch` runs the pixel and layout
  rules of `@casoon/visual-wasm` (`visual/*`) on the visible area and merges them into the main document's
  report, shown like any other finding. The package loads on first use from `visual.js` (with
  `visual_wasm_bg.wasm`, published next to `inspector.js`); start-up of `@casoon/a11y-wasm` is unchanged.
  The host supplies the screenshot (RGBA, `Blob`, `ImageBitmap` or a `data:` URL such as
  `chrome.tabs.captureVisibleTab` returns) because a script tag cannot take one. Without it, or with an
  unreadable one (tainted canvas), only the geometry rules run and the pixel rules are listed under "Rules that
  did not run" (`capability_missing`), never as passed. Frame contents and live rescans are not covered.
  The collector supplies the paint order (`elementsFromPoint`) for `visual/fixed-obscures-content` and marks data
  tables as two-dimensional.
- **Test mode:** *Text spacing* (WCAG 1.4.12 values), *No CSS* and *Focus walk* (real focus along the computed Tab
  order, step by step, flags stops where focus does not land) and *Form errors* (triggers validation without
  sending; per invalid field: message, whether `aria-describedby` links it, `aria-invalid`) switches in the sidebar. Loaded on first use
  from `testmode.js` (published next to `inspector.js`), undone on `hide()`. No attribute or inline style on the
  inspected tree; see [docs/decisions.md](docs/decisions.md).
- **Collector:** playback measurement of autoplay media (`probes: ["media"]`, `media/audio-autoplay-measured`,
  WCAG 1.4.2) via `Scan.withMedia`: paused, muted, duration and audible sound. It changes nothing on the page;
  media that is not ready stays unmeasured, never "paused". Opt-in, see [docs/constraints.md](docs/constraints.md).
- **Collector:** the page-dependent probes of `a11y-rules` 0.28.3 (liveaudit#16). With `rendering: true`
  the collector reports frame reachability (`frames/cross-origin`) and the transform of `html`/`body`
  (`orientation/root-rotated`). `probes: ["paste", "focus", "spacing"]` opts in to the probes that touch
  the page for a moment (`auth/paste-blocked`, `focus/obscured`, `focus/obscured-enhanced`,
  `text-spacing/clipped`); each restores focus, scroll, field values and styles. Without the option those
  rules stay under "Rules that did not run". `DocumentScan.probes` lists the filled columns and any cap.
- **Collector:** the tree scope of each node is passed to the rules (liveaudit#10). The same ID in a shadow
  root and in the document is no longer a duplicate, and an ID reference only reaches targets in its own tree.

- **UI:** a "Tab order" switch in the sidebar numbers the elements the Tab key reaches, on the page. The order
  is computed from the DOM (positive `tabindex` first, then tree order) — nothing is focused, the page sees no
  `focus`/`blur`. Checked against real Tab presses. Frame contents and radio groups are not folded in.

### Changed

- **Page weight:** the details load when the section is opened, from `weight.js` and `page_resources_wasm_bg.wasm` next to
  `inspector.js`. If you copy the files yourself, copy these two as well.
- **Collector:** the DOM collector, scan, report, tab order, weight, media and visual entry now come from the
  published `@casoon/a11y-browser` package ([barrierlab](https://github.com/casoon/barrierlab)) instead of
  `packages/browser`, which is removed. Behaviour and the `HOST_TAG_NAME` host are unchanged; bundle size is the same.
- **Rules:** `@casoon/a11y-wasm` 0.18.0 (`a11y-rules` 0.31.6) replaces 0.17.5. The layout column now carries a
  format version: the collector fills a `Uint16Array` and passes `LAYOUT_VERSION` (1) to `withLayout`; a
  mismatch is reported as not run, never as passed. The module is 203.3 KB gzip.
- **UI:** the sidebar is denser. Finding groups collapse (all open at first, state kept only in memory),
  a text field filters by rule ID and message (markers keep their numbers), and the four state counters
  are the state filters — toggle buttons with `aria-pressed` and a visible explanation — instead of
  counters plus a checkbox fieldset.
- **UI:** a sidebar control keeps keyboard focus when the panel redraws (counters, switches).
- **Build:** CSS comments are stripped from the bundled stylesheet; `inspector.js` is 23.9 KB gzip (was 24.7).
- **Rules:** `@casoon/a11y-wasm` 0.17.0 replaces 0.16.1 and adds the `withMedia` column. The WebAssembly
  module is 198.2 KB gzip, inside the 200 KB budget.
- **Rules:** `@casoon/a11y-wasm` 0.16.1 (`a11y-rules` 0.30.11) replaces 0.16.0: the ACT corrections and
  `orientation/locked`, `timing/meta-refresh-enhanced`, `media/audio-autoplay-measured`. The last one stays
  under "Rules that did not run" until the collector measures media playback.
- **Build:** the WebAssembly size budget goes from 180 to 200 KB gzip (the module is 195.0 KB now).
- **Rules:** `@casoon/a11y-wasm` 0.16.0 replaces 0.15.2. A heuristic without layout columns is now recorded as
  not run instead of an `UNTESTED` finding on the root.

- **Rules:** `@casoon/a11y-wasm` 0.15.2 (`a11y-rules` 0.28.3, 169 rule ids) replaces 0.3.0. New ids
  whose probes the collector does not deliver yet (`frames/cross-origin`, `orientation/root-rotated`,
  `auth/paste-blocked`, `focus/obscured-enhanced`, `text-spacing/clipped`, plus the stylesheet rules)
  show up under "Rules that did not run", never as passed. A missing landmark `main` is now `REVIEW`.
- **Build:** the WebAssembly size budget goes from 100 to 180 KB gzip (the module is 169.3 KB now).

- **Dependencies:** Astro 7.4.7, `@astrojs/check` 0.9.12 and jsdom 30.1.3 clear the transitive `vite`, `zod`, `undici`, `fast-uri` advisories; a workspace override pins `source-map-js` to >= 1.2.2. `pnpm audit` reports none.
- **Pages:** the project site uses the current shared theme (0.30.4).
- **Pages:** the footer links the matching CASOON service page.
- **Site:** the footer follows the page language instead of always showing German text, and the
  start page carries a release teaser and an FAQ (theme 0.11.1).

### Fixed

- **Live mode:** a rescan no longer leaves the popover stuck open. Popover, keyboard focus and the scroll position of
  the list survive a rescan as long as the finding does.
- **Live mode:** the sidebar switch shows the running state right away and follows `unwatch()`.
- **Live mode:** `show()` with another root or other options is no longer overwritten by the next rescan; live mode
  continues with them. `hide()` and `unwatch()` also take effect while a scan is still running.
- **Live mode:** tab order numbers and the focus walk stay complete after a rescan, and a rescanned subtree is no longer
  labelled as a same-origin frame or counted as a document.
- **Test mode:** the focus walk recognises focus inside shadow roots. The form test honours `aria-errormessage`, tells a
  description that was there before validation from an error message, and says so when the page has no form.
- **Test mode:** the sidebar says when `testmode.js` is missing next to `inspector.js`.
- **Page weight:** `testmode.js` is not counted as part of the inspected page.
- **Site:** the demo ships the test mode, the embedding guide copies every file of the package, and the demo no longer
  calls contrast rules that did not run `UNTESTED`.
- **Collector:** with `@casoon/a11y-wasm` 0.17.5, visually hidden text (the `.sr-only` pattern) gets no contrast finding
  (the collector sets the new flag bit), and `color/link-indistinct`, `contrast/control-*` and
  `images/css-image-text-alternative` are listed as not run instead of run with zero findings.
- **Collector:** a page that overrides the style API (`getComputedStyle` and the like) no longer aborts the scan. The
  document runs without the rendering pass, the rules that need it are reported as not run, and
  `DocumentScan.renderingError` names the reason.
- **Collector:** contrast uses `-webkit-text-fill-color` when set, and text above an absolutely positioned
  surface that is not its ancestor (overlay, image beside it) is reported `UNTESTED` instead of being measured
  against the page background. Surfaces at `opacity: 0` do not count. Found by the conformance corpus.
- **Site:** the link to the demo page in the screenshot caption on the start page is underlined,
  so it no longer depends on colour alone.
