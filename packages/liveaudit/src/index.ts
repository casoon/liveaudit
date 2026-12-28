/**
 * Die öffentliche Schnittstelle von LiveAudit.
 *
 * **LiveAudit prüft, es repariert nicht.** Das Werkzeug verändert den geprüften
 * Teilbaum nicht: keine `data-*`-Attribute zur Element-Identifikation, keine
 * Inline-Styles am Zielelement. Die Zuordnung läuft über
 * `WeakMap<Element, NodeId>` im Speicher.
 *
 * **Ohne Freischaltung passiert nichts.** Das Script legt dann kein globales
 * Objekt an und lädt nichts nach — freigeschaltet wird per `?liveaudit` in der
 * URL oder einem `localStorage`-Eintrag `liveaudit`. Siehe [`gate`].
 *
 * Auch freigeschaltet startet nichts von selbst: Das WASM-Modul lädt erst beim
 * ersten `init()`, der Inspector-Layer erscheint erst bei `show()`.
 */

import { type LiveHandle, type LiveOptions, watch as watchLive } from "@casoon/a11y-browser/live";
import { measureMedia } from "@casoon/a11y-browser/media";
import { type ScanOptions, type ScanResult, scan } from "@casoon/a11y-browser/scan";
import type { VisualOptions } from "@casoon/a11y-browser/visual";
import type { VisualEntry } from "@casoon/a11y-browser/visual-entry";
import initCore from "@casoon/a11y-wasm";
import {
  configureLive,
  type DockSide,
  dock as dockLayer,
  hide as hideLayer,
  isVisible as layerVisible,
  redraw,
  setOwnResources,
  show as showLayer,
} from "@liveaudit/ui";

import { forget, isEnabled, remember } from "./gate.ts";

// Bundle, Nachgeladenes und WASM-Module liegen nebeneinander (siehe scripts/bundle.js) und
// gehören nicht zur geprüften Seite — beim Seitengewicht zählen sie nicht mit.
// Nur gemerkt, nicht angewendet: Das ändert nichts an der Seite, auch ohne
// Freischaltung nicht.
setOwnResources([
  import.meta.url,
  new URL("a11y_wasm_bg.wasm", import.meta.url).href,
  new URL("testmode.js", import.meta.url).href,
  new URL("weight.js", import.meta.url).href,
  new URL("page_resources_wasm_bg.wasm", import.meta.url).href,
  new URL("visual.js", import.meta.url).href,
  new URL("visual_wasm_bg.wasm", import.meta.url).href,
]);

export type { ArenaColumns, Collected, FrameRef } from "@casoon/a11y-browser/collect";
export { collect, countNodes, HOST_TAG_NAME } from "@casoon/a11y-browser/collect";
export type { MediaSample } from "@casoon/a11y-browser/media";
export * from "@casoon/a11y-browser/report";
export type {
  DocumentScan,
  ProbeName,
  ProbeReport,
  ScanOptions,
  ScanResult,
  UntestedScope,
} from "@casoon/a11y-browser/scan";
export type {
  ScreenshotSource,
  VisualOptions,
  VisualScreenshot,
} from "@casoon/a11y-browser/visual";
export type { DockSide } from "@liveaudit/ui";

/** Was `show()` über den Scan hinaus steuert. */
export interface ShowOptions extends ScanOptions {
  /** An welcher Kante die Seitenleiste andockt. Ohne Angabe die gemerkte. */
  dock?: DockSide;
}

/** Was `watch()` über `show()` hinaus steuert. */
export interface WatchOptions extends ShowOptions, LiveOptions {}
export { elementOf, scan } from "@casoon/a11y-browser/scan";
export { FLAG, forget, isEnabled, remember } from "./gate.ts";

let ready: Promise<unknown> | null = null;
let live: LiveHandle | null = null;

/**
 * Ob der Live-Modus gewollt ist — nicht, ob schon beobachtet wird: Der Scan
 * davor ist asynchron, und solange er läuft, gibt es noch kein `live`.
 */
let liveAn = false;
let liveZeiten: LiveOptions = {};

/** Zählt `show()` und `hide()`: Nur der jüngste Aufruf darf den Layer zeichnen. */
let lauf = 0;

/**
 * Womit zuletzt gescannt wurde.
 *
 * Der Schalter in der Seitenleiste nimmt keine Argumente entgegen. Ohne dieses
 * Gedächtnis fiele beim Einschalten des Live-Modus ein ausdrücklich gewählter
 * Prüfbereich oder der Kontrastdurchgang weg — und zwar stillschweigend.
 */
let zuletzt: { root?: Element; options?: WatchOptions } = {};

/** Die Direktive, ohne die Chrome kein WebAssembly instanziiert. */
const CSP_HINWEIS =
  "LiveAudit could not instantiate the WebAssembly module. This page's Content " +
  "Security Policy does not allow WebAssembly — add `wasm-unsafe-eval` to the " +
  "`script-src` directive.";

/**
 * Erkennt, ob ein Fehlschlag von der Content Security Policy kommt.
 *
 * Browser melden das unterschiedlich: Chrome wirft einen `CompileError` oder
 * einen `EvalError`, Firefox einen `TypeError` mit einem Hinweis auf
 * `unsafe-eval`. Keiner davon sagt von sich aus „CSP".
 */
function istCspFehler(err: unknown): boolean {
  if (typeof WebAssembly !== "undefined" && err instanceof WebAssembly.CompileError) return true;
  if (err instanceof EvalError) return true;
  const text = err instanceof Error ? `${err.name} ${err.message}` : String(err);
  return /unsafe-eval|Content Security Policy|CSP/i.test(text);
}

/**
 * Lädt und initialisiert das WASM-Modul. Mehrfache Aufrufe teilen sich eine
 * Ladung.
 *
 * Scheitert die Instanziierung an einer strikten Content Security Policy, wirft
 * diese Funktion einen Fehler, der die fehlende Direktive benennt — der
 * ursprüngliche Fehler hängt als `cause` daran. Ohne diese Einordnung sieht der
 * Fehlschlag nicht nach CSP aus, und wer das Werkzeug einbindet, sucht an der
 * falschen Stelle.
 */
export function init(): Promise<unknown> {
  ready ??= initCore().catch((err: unknown) => {
    ready = null; // Ein Fehlschlag darf den nächsten Versuch nicht blockieren.
    if (istCspFehler(err)) throw new Error(CSP_HINWEIS, { cause: err });
    throw err;
  });
  return ready;
}

let visualReady: Promise<VisualEntry> | null = null;

/**
 * Lädt `visual.js` (und damit `@casoon/visual-wasm`) erst jetzt, beim ersten
 * Aufruf mit `visual` — wie `testmode.js`. Der Start von `@casoon/a11y-wasm`
 * und das Gewicht von `inspector.js` bleiben davon unberührt.
 */
function loadVisual(): Promise<VisualEntry> {
  visualReady ??= (
    import(/* @vite-ignore */ new URL("visual.js", import.meta.url).href) as Promise<{
      default: VisualEntry;
    }>
  ).then(async ({ default: entry }) => {
    await entry.init();
    return entry;
  });
  visualReady.catch(() => {
    visualReady = null; // Ein Fehlschlag darf den nächsten Versuch nicht blockieren.
  });
  return visualReady;
}

/** Hängt die visuelle Prüfung an den Bericht des Hauptdokuments. */
async function addVisual(result: ScanResult, options: true | VisualOptions): Promise<void> {
  const main = result.documents[0];
  const win = main?.idToElement.get(0)?.ownerDocument.defaultView;
  if (main === undefined || !win) return;
  try {
    const entry = await loadVisual();
    const run = await entry.run(main.idToElement, win, options === true ? {} : options);
    main.report = entry.mergeReports(main.report, run.report);
    main.visual = {
      withScreenshot: run.withScreenshot,
      screenshotError: run.screenshotError,
      boxes: run.boxes,
    };
  } catch (fehler) {
    // Die Regelprüfung bleibt gültig; die visuelle ist nicht gelaufen und sagt es.
    main.visualError = String((fehler as Error)?.message ?? fehler).slice(0, 200);
  }
}

/** Initialisiert das Modul, falls nötig, und scannt das Dokument. */
export async function scanDocument(root?: Element, options?: ScanOptions): Promise<ScanResult> {
  await init();
  const wurzel = root ?? document.documentElement;
  let optionen = options ?? {};
  // Die Wiedergabe-Messung wartet auf Metadaten und Anlaufen, der Scan ist
  // synchron: Sie läuft vorab und reicht ihre Messwerte durch.
  if (optionen.rendering === true && optionen.probes?.includes("media") && !optionen.media) {
    optionen = { ...optionen, media: await measureMedia(wurzel) };
  }
  const result = scan(wurzel, optionen);
  if (optionen.visual) await addVisual(result, optionen.visual);
  return result;
}

/**
 * Scannt und zeigt den Inspector-Layer.
 *
 * Der Layer hängt in genau einem Host `<liveaudit-inspector>` als letztes Kind
 * von `<body>` und ist `position: fixed` mit `pointer-events: none` — er
 * verändert damit weder Layout noch Scrollhöhe der Seite und fängt keine Klicks
 * ab, die der Seite gelten.
 *
 * Läuft der Live-Modus, läuft er danach mit diesem Ergebnis, dieser Wurzel und
 * diesen Optionen weiter. Kommt während des Scans ein `hide()` oder ein neuerer
 * Aufruf dazu, bleibt es beim zurückgegebenen Ergebnis — gezeichnet wird nichts.
 */
export async function show(root?: Element, options?: ShowOptions): Promise<ScanResult> {
  zuletzt = { root, options };
  const meiner = ++lauf;
  const result = await scanDocument(root, options);
  if (meiner !== lauf) return result;

  live?.stop();
  live = null;
  showLayer(result, options?.dock);
  if (liveAn) {
    live = watchLive(
      result,
      root ?? document.documentElement,
      (aktualisiert) => showLayer(aktualisiert),
      { ...options, ...liveZeiten },
    );
  }
  return result;
}

/**
 * Die Kante wechseln, an der die Seitenleiste andockt, ohne neu zu scannen.
 *
 * Welche Kante frei ist, weiß nur der Prüfende: Eine Seite mit fixierter
 * Kopfzeile verträgt kein Andocken oben. Die Wahl wird gemerkt.
 */
export function dock(side: DockSide): void {
  dockLayer(side);
}

/**
 * Scannt, zeigt den Layer und hält ihn auf Stand, solange sich die Seite ändert.
 *
 * Beobachtet wird entprellt, und neu gescannt wird nur der geänderte Teilbaum —
 * der Collector ist der gemessene Engpass, ein Vollscan je Mutation wäre
 * spürbar. Regeln, die dem Dokument als Ganzes gelten, bleiben dabei auf dem
 * Stand des letzten vollständigen Scans; siehe `@casoon/a11y-browser/live`.
 */
export async function watch(root?: Element, options?: WatchOptions): Promise<ScanResult> {
  liveZeiten = { debounceMs: options?.debounceMs, maxWaitMs: options?.maxWaitMs };
  liveAn = true;
  try {
    return await show(root, options);
  } catch (err) {
    // Ohne Scan gibt es nichts zu beobachten — der Schalter darf nicht „an" zeigen.
    if (live === null) {
      liveAn = false;
      redraw();
    }
    throw err;
  }
}

/**
 * Scannt sofort neu — für Änderungen, die keine Mutation sind: Zustände über
 * `:checked`, `:has()` oder Custom Properties, oder das Ende eines Übergangs.
 *
 * Im Live-Modus wird nur `root` neu gescannt und eingefügt, ohne Angabe die
 * beobachtete Wurzel. Ohne Live-Modus wiederholt es den letzten `show()` über
 * dessen ganzen Prüfbereich; `root` wird dann nicht beachtet.
 */
export async function rescan(root?: Element): Promise<void> {
  if (live !== null) live.rescan(root);
  else await show(zuletzt.root, zuletzt.options);
}

/** Beendet den Live-Modus. Der Layer bleibt stehen, wie er ist. */
export function unwatch(): void {
  stoppeLive();
  redraw(); // Der Schalter in der Seitenleiste zeigt sonst weiter „an".
}

function stoppeLive(): void {
  liveAn = false;
  live?.stop();
  live = null;
}

// Der Schalter in der Seitenleiste. Die Oberfläche kennt `watch()` nicht — sie
// hängt unter `browser`, nicht über diesem Paket —, deshalb wird er hier
// angemeldet.
configureLive({
  isActive: () => liveAn,
  toggle: (an) => {
    if (an) void watch(zuletzt.root, zuletzt.options);
    else unwatch();
  },
});

/** Entfernt den Inspector-Layer. Danach ist von LiveAudit nichts mehr im DOM. */
export function hide(): void {
  // Ohne den Layer gibt es nichts mehr aufzufrischen — weiterzuscannen wäre
  // Arbeit, die niemand sieht. Ein noch laufender Scan zeichnet nicht mehr.
  lauf++;
  stoppeLive();
  hideLayer();
}

/** Das globale Objekt, das `dist/inspector.js` bereitstellt. */
export interface LiveAuditApi {
  init(): Promise<unknown>;
  scan(root?: Element, options?: ScanOptions): Promise<ScanResult>;
  show(root?: Element, options?: ShowOptions): Promise<ScanResult>;
  /** Wie `show()`, hält den Layer aber auf Stand, solange sich die Seite ändert. */
  watch(root?: Element, options?: WatchOptions): Promise<ScanResult>;
  /** Scannt sofort neu, im Live-Modus nur `root`. */
  rescan(root?: Element): Promise<void>;
  /** Beendet den Live-Modus; der Layer bleibt. */
  unwatch(): void;
  dock(side: DockSide): void;
  hide(): void;
  isVisible(): boolean;
  /** Merkt die Freischaltung für diese Herkunft vor. */
  remember(): void;
  /** Nimmt eine vorgemerkte Freischaltung zurück. */
  forget(): void;
}

const api: LiveAuditApi = {
  init,
  scan: scanDocument,
  show,
  watch,
  rescan,
  unwatch,
  dock,
  hide,
  isVisible: layerVisible,
  remember,
  forget,
};

declare global {
  var LiveAudit: LiveAuditApi | undefined;
}

/**
 * Schaltet LiveAudit frei, ohne das Flag zu setzen — für Tests und eigene
 * Oberflächen, die das Werkzeug programmgesteuert einsetzen.
 */
export function enable(): LiveAuditApi {
  globalThis.LiveAudit = api;
  return api;
}

// Ohne Freischaltung wird kein globales Objekt angelegt. Das Modul bleibt
// importierbar — wer es als Abhängigkeit einbindet, ruft `enable()`.
if (isEnabled()) enable();

export default api;
