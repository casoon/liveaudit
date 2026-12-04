/**
 * Die visuelle Prüfung: Spalten aus dem Live-DOM, Screenshot, `@casoon/visual-wasm`.
 *
 * Das Paket ist optional und wird nur geladen, wenn der Aufrufer `visual`
 * anfordert — der Start von `@casoon/a11y-wasm` bleibt davon unberührt. Hier
 * steht nur die Übersetzung: Die Regeln liegen in `visual-audit` in barrierlab,
 * der Bericht ist derselbe `a11y-report` wie beim Regelbestand.
 *
 * **Ein Screenshot ist keine Selbstverständlichkeit.** Ein Script-Tag auf der
 * Seite kann keinen machen (`getDisplayMedia` braucht eine Nutzergeste, ein
 * Canvas der Seite kennt das gerenderte Bild nicht). Den Screenshot liefert der
 * Host — eine Erweiterung über `chrome.tabs.captureVisibleTab`, ein Test über
 * Playwright. Fehlt er oder ist er nicht lesbar (verseuchtes Canvas), läuft nur
 * die Geometrie (`runAuditGeometry`) und die Pixelregeln stehen als
 * `capability_missing` im Bericht, nie als bestanden.
 */

import type * as VisualWasm from "@casoon/visual-wasm";

import { flatParent } from "./collect.ts";
import { istOptischVerborgen, parseColor, perTabErreichbar } from "./rendering.ts";
import type { Report, Summary } from "./report.ts";

/** Das geladene Modul `@casoon/visual-wasm` (initialisiert). */
export type VisualModule = Pick<typeof VisualWasm, "VisualScan" | "runAuditGeometry">;

/** Ein Screenshot als rohes RGBA8 in Gerätepixeln. */
export interface VisualScreenshot {
  width: number;
  height: number;
  rgba: Uint8Array | Uint8ClampedArray;
}

/**
 * Was ein Host als Screenshot liefern darf. Ein `Blob`, eine `data:`-URL (so
 * liefert `chrome.tabs.captureVisibleTab`) oder ein `ImageBitmap` wird über ein
 * `OffscreenCanvas` in RGBA gewandelt; verseuchte Quellen werfen dabei.
 */
export type ScreenshotSource = VisualScreenshot | Blob | ImageBitmap | string;

export interface VisualOptions {
  /**
   * Liefert den Screenshot des sichtbaren Bereichs, genau wie die Seite ihn
   * jetzt zeigt. `null` oder ein Fehler heißt: kein Screenshot. Ohne diese
   * Funktion läuft nur die Geometrie.
   */
  screenshot?: () => ScreenshotSource | null | Promise<ScreenshotSource | null>;
  /** Sprache der Meldungen, `"en"` (Vorgabe) oder `"de"`. */
  locale?: "en" | "de";
}

/** Bits der Flag-Spalte, passend zur Tabelle in `@casoon/visual-wasm`. */
const F_TEXT = 0x001;
const F_INTERACTIVE = 0x002;
const F_IMAGE = 0x004;
const F_FIXED = 0x008;
const F_CLIPS = 0x010;
const F_TWO_DIM = 0x020;

const BILD_TAGS = new Set(["img", "svg", "canvas", "video", "picture"]);
const INTERAKTIV_ROLLEN = new Set([
  "button",
  "link",
  "checkbox",
  "radio",
  "switch",
  "tab",
  "menuitem",
  "menuitemcheckbox",
  "menuitemradio",
  "option",
  "slider",
  "spinbutton",
  "textbox",
  "combobox",
]);

/** Die Spalten, die über die WASM-Grenze gehen. */
export interface VisualColumns {
  /** Arena-Index des Elements als Text — darüber löst die Oberfläche das Element auf. */
  nodeIds: string[];
  parentIdx: Int32Array;
  rectsXywh: Float32Array;
  flags: Uint16Array;
  textColors: Int32Array;
  /** Je Box: Anzahl der Treffer in `topNodeIdx`, `-1` = kein Treffertest. Leer, wenn keine Daten. */
  topNodeCounts: Int32Array;
  /** Die obersten Knoten je Box (Indizes in `nodeIds`), in Boxreihenfolge aneinandergehängt. */
  topNodeIdx: Int32Array;
}

/** Ob ein Element eine Datentabelle ist (zweidimensionaler Inhalt: darf in beide Richtungen scrollen). */
function istDatentabelle(el: Element): boolean {
  if (el.localName !== "table") return false;
  const rolle = el.getAttribute("role")?.trim().toLowerCase() ?? "";
  if (rolle === "presentation" || rolle === "none") return false;
  return el.querySelector("th, caption") !== null;
}

/** Ob ein Element eigenen, sichtbaren Text trägt. */
function hatEigenenText(el: Element): boolean {
  for (const k of el.childNodes) {
    if (k.nodeType === 3 && (k.textContent ?? "").trim() !== "") return true;
  }
  return false;
}

/**
 * Hebt die Spalten für die visuelle Prüfung aus dem Dokument.
 *
 * Nur Elemente, über die die Regeln etwas sagen können — Text, Bedienelemente,
 * Bilder — und nur solche, die im sichtbaren Bereich liegen: Der Screenshot
 * zeigt nicht mehr. Koordinaten sind die des Fensters (`getBoundingClientRect`),
 * der Ursprung des Screenshots liegt also bei `(0, 0)`.
 */
export function collectVisual(idToElement: Map<number, Element>, win: Window): VisualColumns {
  const vw = win.innerWidth;
  const vh = win.innerHeight;

  const nodeIds: string[] = [];
  const rects: number[] = [];
  const flags: number[] = [];
  const colors: number[] = [];
  const boxEl: Element[] = [];
  const parentEl: (Element | null)[] = [];
  const indexOf = new Map<Element, number>();

  for (const [id, el] of idToElement) {
    const ln = el.localName;
    const rolle = el.getAttribute("role")?.trim().toLowerCase() ?? "";
    const bild = BILD_TAGS.has(ln) || rolle === "img";
    const interaktiv = perTabErreichbar(el) || INTERAKTIV_ROLLEN.has(rolle);
    const text = hatEigenenText(el);
    if (!bild && !interaktiv && !text) continue;

    const r = el.getBoundingClientRect();
    if (!(r.width > 0 && r.height > 0)) continue;
    if (r.right <= 0 || r.bottom <= 0 || r.left >= vw || r.top >= vh) continue;

    const stil = win.getComputedStyle(el);
    if (stil.display === "none" || stil.visibility === "hidden" || stil.visibility === "collapse") {
      continue;
    }
    if (istOptischVerborgen(stil, el)) continue;

    let f = 0;
    if (text) f |= F_TEXT;
    if (interaktiv) f |= F_INTERACTIVE;
    if (bild) f |= F_IMAGE;
    if (stil.position === "fixed" || stil.position === "sticky") f |= F_FIXED;
    if (/^(hidden|clip)$/.test(stil.overflowX) || /^(hidden|clip)$/.test(stil.overflowY)) {
      f |= F_CLIPS;
    }
    if (istDatentabelle(el)) f |= F_TWO_DIM;

    // Halbdurchsichtiger oder nicht lesbarer Text: unbekannt, nie geraten.
    const farbe = parseColor(stil.webkitTextFillColor || stil.color);
    colors.push(farbe !== 0 && (farbe & 0xff) === 0xff ? (farbe >>> 8) & 0xffffff : -1);

    indexOf.set(el, nodeIds.length);
    boxEl.push(el);
    nodeIds.push(String(id));
    parentEl.push(flatParent(el));
    rects.push(r.x, r.y, r.width, r.height);
    flags.push(f);
  }

  // Der nächste Vorfahre, der selbst eine Box hat — die Regeln fragen nach
  // Einschluss und Überlappung, nicht nach dem DOM-Elternteil.
  const parentIdx = new Int32Array(nodeIds.length);
  for (let i = 0; i < nodeIds.length; i++) {
    let cur = parentEl[i] ?? null;
    let p = -1;
    while (cur !== null) {
      const hit = indexOf.get(cur);
      if (hit !== undefined) {
        p = hit;
        break;
      }
      cur = flatParent(cur);
    }
    parentIdx[i] = p;
  }

  // Paint-Reihenfolge für `visual/fixed-obscures-content`: Wer liegt an fünf
  // Punkten jeder Text-/Bedienbox obenauf? Feste Boxen und Boxen anderer Art
  // bekommen keinen Treffertest (-1).
  const counts = new Int32Array(nodeIds.length).fill(-1);
  const hits: number[] = [];
  for (let i = 0; i < nodeIds.length; i++) {
    const f = flags[i] ?? 0;
    if ((f & F_FIXED) !== 0 || (f & (F_TEXT | F_INTERACTIVE)) === 0) continue;
    const el = boxEl[i] as Element;
    const x0 = Math.max(rects[4 * i] as number, 0);
    const y0 = Math.max(rects[4 * i + 1] as number, 0);
    const x1 = Math.min((rects[4 * i] as number) + (rects[4 * i + 2] as number), vw);
    const y1 = Math.min((rects[4 * i + 1] as number) + (rects[4 * i + 3] as number), vh);
    const w = x1 - x0;
    const h = y1 - y0;
    if (!(w > 0 && h > 0)) continue;
    const root = el.getRootNode() as Document | ShadowRoot;
    if (typeof root.elementsFromPoint !== "function") continue;
    const inset = Math.min(2, w / 4, h / 4);
    const punkte: [number, number][] = [
      [x0 + w / 2, y0 + h / 2],
      [x0 + inset, y0 + inset],
      [x1 - inset, y0 + inset],
      [x0 + inset, y1 - inset],
      [x1 - inset, y1 - inset],
    ];
    const gefunden = new Set<number>();
    for (const [x, y] of punkte) {
      let cur: Element | null = root.elementsFromPoint(x, y)[0] ?? null;
      while (cur !== null) {
        const k = indexOf.get(cur);
        if (k !== undefined) {
          gefunden.add(k);
          break;
        }
        cur = flatParent(cur);
      }
    }
    counts[i] = gefunden.size;
    hits.push(...gefunden);
  }

  return {
    nodeIds,
    parentIdx,
    rectsXywh: Float32Array.from(rects),
    flags: Uint16Array.from(flags),
    textColors: Int32Array.from(colors),
    topNodeCounts: counts,
    topNodeIdx: Int32Array.from(hits),
  };
}

function istRgba(q: ScreenshotSource): q is VisualScreenshot {
  return typeof q === "object" && q !== null && "rgba" in q && "width" in q;
}

/** Wandelt eine Screenshot-Quelle in rohes RGBA. Wirft bei verseuchter oder unlesbarer Quelle. */
export async function toRgba(quelle: ScreenshotSource): Promise<VisualScreenshot> {
  if (istRgba(quelle)) return quelle;

  let bitmap: ImageBitmap;
  if (typeof quelle === "string") {
    const antwort = await fetch(quelle);
    bitmap = await createImageBitmap(await antwort.blob());
  } else if (quelle instanceof Blob) {
    bitmap = await createImageBitmap(quelle);
  } else {
    bitmap = quelle;
  }
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (ctx === null) throw new Error("no 2d context for the screenshot");
  ctx.drawImage(bitmap, 0, 0);
  const data = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
  return { width: data.width, height: data.height, rgba: new Uint8Array(data.data.buffer) };
}

/** Das Ergebnis der visuellen Prüfung eines Dokuments. */
export interface VisualRun {
  report: Report;
  /** `true`, wenn die Pixelregeln liefen; sonst nur Geometrie. */
  withScreenshot: boolean;
  /** Warum kein Screenshot da war, soweit er angefordert wurde und scheiterte. */
  screenshotError?: string;
  boxes: number;
}

/**
 * Läuft die visuelle Prüfung für ein Dokument.
 *
 * Mit Screenshot: Pixel- und Geometrieregeln. Ohne — oder wenn er sich nicht in
 * RGBA wandeln lässt — nur die Geometrie; die Pixelregeln stehen dann als
 * `capability_missing` im Bericht.
 */
export async function runVisual(
  idToElement: Map<number, Element>,
  win: Window,
  modul: VisualModule,
  options: VisualOptions = {},
): Promise<VisualRun> {
  const cols = collectVisual(idToElement, win);
  const vw = win.innerWidth;
  const vh = win.innerHeight;
  const args = [
    cols.nodeIds,
    cols.parentIdx,
    cols.rectsXywh,
    cols.flags,
    cols.textColors,
    cols.topNodeCounts,
    cols.topNodeIdx,
    options.locale,
  ] as const;

  let shot: VisualScreenshot | null = null;
  let screenshotError: string | undefined;
  if (options.screenshot !== undefined) {
    try {
      const quelle = await options.screenshot();
      if (quelle !== null) shot = await toRgba(quelle);
    } catch (fehler) {
      screenshotError = String((fehler as Error)?.message ?? fehler).slice(0, 200);
    }
  }

  if (shot === null) {
    const report = modul.runAuditGeometry(0, 0, vw, vh, ...args) as Report;
    return { report, withScreenshot: false, screenshotError, boxes: cols.nodeIds.length };
  }

  // Das Verhältnis folgt dem Bild, nicht `devicePixelRatio`: Der Screenshot ist
  // das, was die Pixelregeln lesen, und er kann gezoomt oder skaliert sein.
  const scan = new modul.VisualScan(
    shot.width,
    shot.height,
    shot.width / vw,
    new Uint8Array(shot.rgba.buffer, shot.rgba.byteOffset, shot.rgba.byteLength),
  );
  try {
    const report = scan.runAudit(0, 0, vw, vh, ...args) as Report;
    return { report, withScreenshot: true, boxes: cols.nodeIds.length };
  } finally {
    scan.free();
  }
}

const SUMMARY_KEYS: (keyof Summary)[] = [
  "fail",
  "review",
  "pass",
  "untested",
  "critical",
  "high",
  "medium",
  "low",
  "rules_not_run",
];

/** Hängt den visuellen Bericht an den Regelbericht; die Zusammenfassung wird addiert. */
export function mergeReports(base: Report, visual: Report): Report {
  const summary = { ...base.summary };
  for (const k of SUMMARY_KEYS) summary[k] += visual.summary[k] ?? 0;
  return {
    ...base,
    findings: [...base.findings, ...visual.findings],
    rule_runs: [...base.rule_runs, ...visual.rule_runs],
    summary,
  };
}
