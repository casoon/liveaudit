/**
 * Der Scan: Collector → Arena → Regelbestand → `Finding[]`.
 *
 * Ein `<iframe>` ist ein eigenes Dokument mit eigenem ID-Raum. Es wird deshalb
 * eigenständig gescannt und nicht in die Arena des umgebenden Dokuments
 * eingebettet — siehe `docs/decisions.md`, „Same-Origin-iframes als eigener
 * Scan". Ein nicht erreichbarer Frame erzeugt einen `UNTESTED`-Geltungsbereich,
 * kein Schweigen.
 */

import { Scan } from "@casoon/a11y-wasm";

import { collect, type FrameRef } from "./collect.ts";
import type { MediaSample } from "./media.ts";
import { applyProbes, collectProbes, type ProbeName, type ProbeReport } from "./probes.ts";
import { collectRendering, LAYOUT_VERSION, measureFocus } from "./rendering.ts";
import type { Report } from "./report.ts";
import type { VisualOptions } from "./visual.ts";

/** Ein Bereich, über den der Scan bewusst keine Aussage trifft. */
export interface UntestedScope {
  /**
   * Cross-Origin ist der übliche Grund. Ein Same-Origin-Frame, der noch nicht
   * geladen ist, ist von außen nicht davon zu unterscheiden und landet hier
   * ebenfalls.
   */
  reason: "cross-origin-frame";
  /** Arena-Index des `<iframe>` im Dokument, das diesen Bereich meldet. */
  node: number;
  src: string | null;
}

/** Ein gescanntes Dokument: das Hauptdokument oder ein Same-Origin-Frame. */
export interface DocumentScan {
  /** `0` ist das Hauptdokument. */
  id: number;
  /** Wo dieses Dokument hängt — `null` beim Hauptdokument. */
  parent: { document: number; node: number } | null;
  nodes: number;
  report: Report;
  /** Element-Identität ohne Mutation des geprüften Teilbaums. */
  elementToId: WeakMap<Element, number>;
  idToElement: Map<number, Element>;
  untested: UntestedScope[];
  /**
   * Was die Messungen für die seitenabhängigen Regeln geliefert haben — nur mit
   * `rendering`. Eine Spalte, die hier fehlt, ist nicht gemessen worden, und die
   * zugehörige Regel steht im Bericht als nicht gelaufen.
   */
  probes?: ProbeReport;
  /**
   * Die Seite hat die Browser-APIs, die die Messung braucht, unbrauchbar gemacht
   * (überschriebene Prototypen). Das Dokument läuft dann ohne Messung; die
   * seitenabhängigen Regeln stehen als nicht gelaufen im Bericht, nie als bestanden.
   */
  renderingError?: string;
  /**
   * Die visuelle Prüfung (`visual`), nur am Hauptdokument. Ihre Befunde und
   * Regelläufe stehen schon in `report`; hier steht, womit sie liefen.
   * `withScreenshot: false` heißt: nur Geometrie, die Pixelregeln stehen als
   * nicht gelaufen im Bericht.
   */
  visual?: { withScreenshot: boolean; screenshotError?: string; boxes: number };
  /** Das Paket `@casoon/visual-wasm` ließ sich nicht laden oder lief in einen Fehler. */
  visualError?: string;
}

export interface ScanResult {
  /** `documents[0]` ist das Hauptdokument. */
  documents: DocumentScan[];
  /** Millisekunden im Collector — der gemessene Engpass, siehe `spike/ERGEBNIS.md`. */
  collectMs: number;
  /** Millisekunden für den gesamten Scan, inklusive Arena-Aufbau und Regeln. */
  totalMs: number;
  /** Millisekunden im Tier-3-Durchgang. `0`, wenn er nicht lief. */
  renderingMs: number;
}

export interface ScanOptions {
  /**
   * Berechnete Stile miterheben und damit die Kontrastregeln laufen lassen.
   *
   * Kostet nach der Messung vom 20.09.2026 das 1,9- bis 4,6-fache des
   * Collectors (`examples/tier3.html`), deshalb abschaltbar und nicht Vorgabe.
   * Ohne ihn melden die Kontrastregeln `UNTESTED` — nicht `PASS`.
   */
  rendering?: boolean;
  /**
   * Die Fokus-Sichtbarkeit messen (WCAG 2.4.7). Fokussiert jedes erreichbare
   * Element einmal und verändert damit den Zustand der Seite — die Seite
   * bekommt `focus`/`blur` und kann darauf reagieren. Nur mit `rendering`.
   * Ohne ihn steht die Fokus-Sichtbarkeit als `UNTESTED` im Bericht.
   */
  focus?: boolean;
  /**
   * Messungen für die seitenabhängigen Regeln, die die Seite für einen Moment
   * verändern — Opt-in, nur mit `rendering`:
   *
   * - `"paste"`: schickt ein synthetisches `paste` an Passwort- und Codefelder
   *   (`auth/paste-blocked`). Handler laufen, der Wert des Feldes wird kurz
   *   geschrieben und zurückgesetzt.
   * - `"focus"`: fokussiert bis zu 300 Bedienelemente und scrollt sie ins Bild
   *   (`focus/obscured`, `focus/obscured-enhanced`). Fokus und Scrollposition
   *   kommen zurück; `focus`/`blur`-Handler der Seite laufen.
   * - `"spacing"`: überschreibt den Textabstand nach WCAG 1.4.12 über ein
   *   adoptiertes Stylesheet (`text-spacing/clipped`). Kein Knoten und kein
   *   Attribut ändert sich.
   * - `"media"`: misst die Wiedergabe selbststartender `<audio>`/`<video>`
   *   (`media/audio-autoplay-measured`, WCAG 1.4.2): läuft es, ist es stumm, wie
   *   lang ist es, hat es hörbaren Ton. Wartet bis zu rund 4,5 s, deshalb nur
   *   über `scanDocument`/`show`/`watch`. Ändert nichts an der Seite; der Ton wird
   *   über `captureStream` und einen nicht verbundenen Analyser abgehört.
   *
   * Ohne Eintrag steht die zugehörige Regel als nicht gelaufen im Bericht. Die
   * lesenden Messungen (Rahmen, Drehung der Wurzel) laufen mit `rendering` immer.
   */
  probes?: readonly ProbeName[];
  /**
   * Die Messwerte der Wiedergabe-Messung (`measureMedia`), wenn `"media"` in
   * `probes` steht. Sie sind asynchron und kommen deshalb vorab; `scanDocument`
   * erhebt sie selbst. Ohne sie bleibt `media/audio-autoplay-measured` nicht gelaufen.
   */
  media?: ReadonlyMap<Element, MediaSample>;
  /**
   * Die visuelle Prüfung (`@casoon/visual-wasm`, Pixel- und Layoutregeln über
   * dem Screenshot) für das Hauptdokument. Der Scan selbst ist synchron und
   * ignoriert die Option; `scanDocument`/`show`/`watch` laden das Paket erst
   * jetzt und hängen den Bericht an `documents[0].report`. Ohne Screenshot
   * (`VisualOptions.screenshot`) läuft nur die Geometrie. Live-Neuscans
   * wiederholen sie nicht — Befunde an geänderten Elementen entfallen dort.
   * Frame-Inhalte sind nicht Teil davon.
   */
  visual?: boolean | VisualOptions;
}

export type { ProbeName, ProbeReport };

interface Pending {
  root: Element;
  parent: { document: number; node: number } | null;
}

/**
 * Scannt `root` und jeden erreichbaren Same-Origin-Frame darunter.
 *
 * Setzt voraus, dass das WASM-Modul initialisiert ist — siehe `init()`.
 */
export function scan(
  root: Element = document.documentElement,
  options: ScanOptions = {},
): ScanResult {
  const started = performance.now();
  let collectMs = 0;
  let renderingMs = 0;

  const documents: DocumentScan[] = [];
  const queue: Pending[] = [{ root, parent: null }];

  while (queue.length > 0) {
    // biome-ignore lint/style/noNonNullAssertion: queue.length > 0.
    const pending = queue.shift()!;
    const id = documents.length;

    const collectStarted = performance.now();
    const collected = collect(pending.root);
    collectMs += performance.now() - collectStarted;

    const c = collected.columns;
    const arena = new Scan(
      c.tag,
      c.parent,
      c.textOff,
      c.textLen,
      c.attrStart,
      c.attrName,
      c.attrValOff,
      c.attrValLen,
      c.blob,
      c.tagDict,
      c.attrDict,
    );

    let report: Report;
    let probes: ProbeReport | undefined;
    let renderingError: string | undefined;
    try {
      if (c.scopes !== null) arena.withScopes(c.scopes);
      if (options.rendering === true) {
        const view = pending.root.ownerDocument.defaultView;
        if (view !== null) {
          const renderingStarted = performance.now();
          try {
            const r = collectRendering(collected.idToElement, c.nodes, view);
            if (options.focus === true) measureFocus(collected.idToElement, r, view);
            const gemessen = collectProbes(collected, r, view, options.probes ?? [], options.media);
            // Erst nach allen Messungen übergeben: Ein Abbruch lässt die Arena unberührt.
            arena.withRendering(r.color, r.background, r.fontSizePx, r.fontWeight, r.flags);
            arena.withLayout(LAYOUT_VERSION, r.layoutFlags, r.order, r.minWidthPx, r.bounds);
            applyProbes(arena, gemessen.columns);
            probes = gemessen.report;
          } catch (fehler) {
            renderingError = String((fehler as Error)?.message ?? fehler).slice(0, 200);
          }
          renderingMs += performance.now() - renderingStarted;
        }
      }
      report = arena.run() as Report;
    } finally {
      arena.free();
    }

    const untested: UntestedScope[] = [];
    for (const frame of collected.frames) {
      const frameRoot = frameRootElement(frame);
      if (frameRoot === null) {
        untested.push({ reason: "cross-origin-frame", node: frame.node, src: frame.src });
        continue;
      }
      queue.push({ root: frameRoot, parent: { document: id, node: frame.node } });
    }

    documents.push({
      id,
      parent: pending.parent,
      nodes: c.nodes,
      report,
      elementToId: collected.elementToId,
      idToElement: collected.idToElement,
      untested,
      probes,
      renderingError,
    });
  }

  return { documents, collectMs, renderingMs, totalMs: performance.now() - started };
}

function frameRootElement(frame: FrameRef): Element | null {
  return frame.document?.documentElement ?? null;
}

/** Das reale Element zu einem Finding, oder `undefined`. */
export function elementOf(scanned: DocumentScan, finding: { location?: { node?: string } }) {
  const node = finding.location?.node;
  return node === undefined ? undefined : scanned.idToElement.get(Number(node));
}
