# Changelog

Format: [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Each release
names the bundled rule set; a change to it that changes findings is at least a
minor version.

## [Unreleased]

### Added

- **Page weight:** other origins are broken down by category and provider, with unknown hosts listed as unknown, and
  scripts and stylesheets in `<head>` that block rendering are named. If the classification cannot load, the section
  says "Not checked".

### Changed

- **Page weight:** the details load when the section is opened, from `weight.js` and `page_resources_wasm_bg.wasm` next to
  `inspector.js`. If you copy the files yourself, copy these two as well.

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

## [0.4.1] - 2026-12-07

**Bundled rules:** `@casoon/a11y-wasm` 0.18.0 (was 0.17.5), built on `a11y-rules` 0.31.6; no changed findings, so a patch version.

### Changed

- **Rules:** the layout column handed to the rule engine carries a format version (`@casoon/a11y-wasm` 0.18.0). A version mismatch is reported as not run, never as passed. The WebAssembly module is 203.3 KB gzipped.

## [0.4.0] - 2026-12-04

**Bundled rules:** `@casoon/a11y-wasm` 0.17.5 (was 0.17.0), built on `a11y-rules` 0.31.4; changed findings, so a minor version.
New files in the package: `testmode.js`, `visual.js` and `visual_wasm_bg.wasm`, each loaded on first use, copied next to `inspector.js`.

### Added

- **Visual check:** `visual: true | { screenshot, locale }` in `scan`/`show`/`watch` runs the pixel and layout rules of `@casoon/visual-wasm` 0.1.0 (`visual/*`) on the visible area, merged into the report of the main document and loaded on first use from `visual.js`. The host supplies the screenshot (RGBA, `Blob`, `ImageBitmap` or a `data:` URL); without a readable one only the geometry rules run and the pixel rules are listed under "Rules that did not run", never as passed. Frame contents and live rescans are not covered.
- **Test mode:** sidebar switches *Text spacing* (WCAG 1.4.12 values), *No CSS*, *Focus walk* (real focus along the computed Tab order; flags stops where it does not land) and *Form errors* (validation without sending, per invalid field whether `aria-describedby` links the message). Loaded on first use from `testmode.js`, undone on `hide()`.
- **UI:** a "Tab order" switch numbers the elements the Tab key reaches, computed from the DOM; nothing is focused. Frame contents and radio groups are not folded in.

### Changed

- **UI:** the sidebar is denser: finding groups collapse, a text field filters by rule ID and message, and the four state counters are the state filters (toggle buttons with `aria-pressed`). A sidebar control keeps keyboard focus when the panel redraws.
- **Rules:** a heuristic without layout columns is recorded as not run instead of an `UNTESTED` finding on the root; `color/link-indistinct`, `contrast/control-*` and `images/css-image-text-alternative` are listed as not run instead of run with zero findings.

### Fixed

- **Contrast:** visually hidden text (the `.sr-only` pattern) gets no contrast finding; `-webkit-text-fill-color` is honoured; text above an absolutely positioned surface that is not its ancestor is reported `UNTESTED` instead of being measured against the page background; surfaces at `opacity: 0` do not count.
- **Scan:** a page that overrides the style API (`getComputedStyle` and the like) no longer aborts the scan. The document runs without the rendering pass, the rules that need it are reported as not run, and `DocumentScan.renderingError` names the reason.

## [0.3.0] - 2026-11-25

**Bundled rules:** `@casoon/a11y-wasm` 0.17.0 (was 0.3.0); changed findings, so a minor version.

### Added

- **Scan:** `probes: ["media"]` measures autoplay `<audio>`/`<video>` for `media/audio-autoplay-measured` (WCAG 1.4.2): playing, muted, duration and audible sound. It changes nothing on the page; media that is not ready stays unmeasured, never "paused". Used with `scanDocument`, `show` and `watch`; live rescans do not re-measure.
- **Scan:** `probes: ["paste", "focus", "spacing"]` runs the page-touching probes for `auth/paste-blocked`,
  `focus/obscured`, `focus/obscured-enhanced` and `text-spacing/clipped`; opt-in, needs `rendering: true`.
  Frame access and the root transform are measured with `rendering: true`.
- **Scan:** shadow roots are separate ID scopes: the same ID in two trees is not a duplicate.

## [0.2.1] - 2026-10-27

**Bundled rules:** unchanged — `@casoon/a11y-wasm` 0.3.0, built on `a11y-rules` 0.13.0.

### Changed

- **Releases:** the package is published from a release workflow with npm Trusted Publishing (provenance, no stored token), after approval in the `npm` environment.

## [0.2.0] - 2026-09-30

**Bundled rules:** `@casoon/a11y-wasm` 0.3.0, built on `a11y-rules` 0.13.0.

### Fixed

- Contrast: colours in `oklch()`, `lab()`, `color()` and other spaces are
  converted to sRGB instead of being read as transparent. A dark theme built on
  oklch tokens was checked against white and stayed silent. A background that
  cannot be read ends the search as undetermined (`UNTESTED`).
- Live mode no longer starves on pages that never settle: it rescans at the
  latest 1 s after the first pending change (`maxWaitMs`).

- Rules no longer run on hidden content: no false `FAIL` for a nameless button
  inside `hidden`, `display: none` or `aria-hidden` (a11y-rules). Labels that
  are not rendered no longer count, and focusable elements under an
  `aria-hidden` ancestor are reported.

### Added

- A checklist: criteria no machine can decide appear once per page as
  `UNTESTED` under `manual/*`.
- Heuristic `REVIEW` checks with the rendering pass: reading order, endless
  animation, reflow, pointer-only controls, obscured focus, target size.
- `scan(root, { rendering: true, focus: true })` measures focus visibility.
  It moves focus through the page once and restores it; without it, focus
  visibility is reported as `UNTESTED`.
- `LiveAudit.rescan(root?)` for changes that are not DOM mutations.
- Live mode also rescans on `change` and `transitionend`.

## [0.1.0] - 2026-09-29

First release on npm.

**Bundled rules:** `@casoon/a11y-wasm` 0.2.1, built on `a11y-rules` 0.12.1
(finding texts in English; `ids/duplicate` per WCAG 2.2, only for referenced ids).

- Inspector layer: frames, markers with popovers, a sidebar that docks to all
  four edges; live mode that rescans only the changed subtree.
- Contrast as an opt-in second pass.
- The sidebar shows what the last scan did — nodes, rules that ran, time — and
  the page weight by type with timings. Sizes the browser does not expose are
  shown as unknown, never as zero.
- Styles are adopted, not inserted as `<style>`: a strict `style-src 'self'`
  needs no hash.
- Inert until unlocked with `?liveaudit` or `enable()`.
