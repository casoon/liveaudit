/**
 * Einstieg für `dist/visual.js`: Spaltenerhebung, Anbindung an
 * `@casoon/visual-wasm` und das Paket selbst, getrennt vom Kern gebündelt und
 * erst bei der ersten visuellen Prüfung geladen. `inspector.js` trägt davon
 * nichts außer dem Lader.
 */

import init, * as wasm from "@casoon/visual-wasm";

import { mergeReports, runVisual, type VisualOptions, type VisualRun } from "./visual.ts";

/** Was `inspector.js` von `visual.js` erwartet. */
export interface VisualEntry {
  /** Instanziiert das WASM-Modul. */
  init(): Promise<unknown>;
  run(idToElement: Map<number, Element>, win: Window, options?: VisualOptions): Promise<VisualRun>;
  mergeReports: typeof mergeReports;
}

const entry: VisualEntry = {
  init: () => init(),
  run: (idToElement, win, options) => runVisual(idToElement, win, wasm, options),
  mergeReports,
};

export default entry;
