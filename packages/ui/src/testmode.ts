/**
 * Test-Modus: Darstellungen, die eine Person prüfen muss, weil kein Scan sie
 * beurteilen kann — Textabstand (WCAG 1.4.12) und die Seite ohne Stylesheets.
 *
 * Wird erst bei Bedarf geladen (`dist/testmode.js`), damit der Kern im Budget
 * bleibt. Die Schalter ändern **nicht** den geprüften Teilbaum: keine
 * Attribute, keine Inline-Styles. Der Textabstand kommt über
 * `document.adoptedStyleSheets`, „Ohne CSS" über `CSSStyleSheet.disabled`. Beides
 * ist vollständig umkehrbar, und `zuruecksetzen()` stellt den Ausgang her.
 *
 * Der Tastatur-Durchlauf bewegt den echten Fokus Schritt für Schritt über die
 * berechnete Tab-Reihenfolge. Das ist ein Eingriff, den die Seite spürt
 * (`focus`/`blur`-Handler laufen) — deshalb nur auf Klick, und der Fokus kehrt
 * am Ende dorthin zurück, wo er war. Die Person beurteilt, was sie sieht; der
 * Durchlauf meldet nur, was sich messen lässt: ob der Fokus tatsächlich landete.
 *
 * Nicht möglich aus der Seite heraus, und deshalb hier bewusst nicht
 * nachgebaut: `prefers-reduced-motion`, `forced-colors`, Browser-Zoom und
 * Viewport-Breite. Eine Nachahmung per CSS prüfte nicht, was die Seite auf
 * diese Einstellungen tut.
 */

import { tabOrder } from "@liveaudit/browser/taborder";

/** WCAG 1.4.12: Zeilenhöhe 1,5, Absatzabstand 2, Zeichen 0,12, Wort 0,16 (je em). */
const TEXTABSTAND = `
  *{line-height:1.5!important;letter-spacing:.12em!important;word-spacing:.16em!important}
  p{margin-bottom:2em!important}
  liveaudit-inspector{line-height:normal!important;letter-spacing:normal!important;word-spacing:normal!important}
`;

export const angeschaltet = new Set<string>();
let textabstand: CSSStyleSheet | null = null;
let abgeschaltet: CSSStyleSheet[] = [];
let gemerkteAdoptierte: CSSStyleSheet[] | null = null;

function schalteTextabstand(an: boolean): void {
  if (an) {
    textabstand ??= new CSSStyleSheet();
    textabstand.replaceSync(TEXTABSTAND);
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, textabstand];
  } else if (textabstand !== null) {
    const weg = textabstand;
    document.adoptedStyleSheets = document.adoptedStyleSheets.filter((s) => s !== weg);
  }
}

function schalteOhneCss(an: boolean): void {
  if (an) {
    abgeschaltet = [];
    for (const sheet of document.styleSheets) {
      if (sheet.disabled) continue;
      sheet.disabled = true;
      abgeschaltet.push(sheet);
    }
    gemerkteAdoptierte = document.adoptedStyleSheets.filter((s) => s !== textabstand);
    document.adoptedStyleSheets =
      textabstand !== null && angeschaltet.has("spacing") ? [textabstand] : [];
  } else {
    for (const sheet of abgeschaltet) sheet.disabled = false;
    abgeschaltet = [];
    if (gemerkteAdoptierte !== null) {
      const dazu = document.adoptedStyleSheets.filter((s) => !gemerkteAdoptierte?.includes(s));
      document.adoptedStyleSheets = [...gemerkteAdoptierte, ...dazu];
      gemerkteAdoptierte = null;
    }
  }
}

/** Was der Durchlauf von außen braucht: die Reihenfolge, einen Platz für die Anzeige, ein Ende. */
export interface DurchlaufKontext {
  karte: ReadonlyMap<number, Element> | undefined;
  wurzel: Element | null;
  fertig(): void;
}

let beendeDurchlauf: (() => void) | null = null;

function beschreibe(el: Element): string {
  const name =
    el.getAttribute("aria-label") ??
    (el as HTMLInputElement).value ??
    el.getAttribute("alt") ??
    el.textContent ??
    "";
  const text = name.trim().replace(/\s+/g, " ").slice(0, 40);
  const kennung = el.id === "" ? "" : `#${el.id}`;
  return `<${el.localName}${kennung}>${text === "" ? "" : ` “${text}”`}`;
}

function durchlauf(k: DurchlaufKontext & { elemente: Element[]; wurzel: Element }): void {
  let i = -1;
  const hud = document.createElement("div");
  hud.setAttribute(
    "style",
    "position:fixed;left:50%;bottom:12px;transform:translateX(-50%);z-index:2147483647;" +
      "pointer-events:auto;background:#111;color:#fff;font:13px/1.4 system-ui,sans-serif;" +
      "padding:8px 12px;border-radius:6px;display:flex;gap:8px;align-items:center;" +
      "max-width:90vw;flex-wrap:wrap",
  );
  const text = document.createElement("span");
  text.setAttribute("style", "flex:1 1 20em");
  const knopf = (label: string, tat: () => void): HTMLButtonElement => {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = label;
    b.addEventListener("click", tat);
    return b;
  };
  const schritt = (richtung: number): void => {
    const n = k.elemente.length;
    if (n === 0) return;
    i = (i + richtung + n) % n;
    const ziel = k.elemente[i] as HTMLElement;
    ziel.focus({ preventScroll: false });
    ziel.scrollIntoView?.({ block: "nearest" });
    const gelandet = document.activeElement === ziel;
    text.textContent = `Stop ${i + 1} of ${n}: ${beschreibe(ziel)}${
      gelandet ? "" : " — focus did not land here"
    }`;
  };
  const ende = (): void => {
    document.removeEventListener("keydown", taste, true);
    hud.remove();
    beendeDurchlauf = null;
    angeschaltet.delete("walk");
    k.fertig();
    // Der Durchlauf startet aus dem Layer; dorthin, zum Knopf, kehrt der Fokus zurück.
    k.wurzel.querySelector<HTMLElement>("#liveaudit-test-walk")?.focus();
  };
  const taste = (e: KeyboardEvent): void => {
    if (e.key === "Escape") ende();
    else if (e.altKey && e.key === "ArrowRight") schritt(1);
    else if (e.altKey && e.key === "ArrowLeft") schritt(-1);
    else return;
    e.preventDefault();
    e.stopPropagation();
  };
  text.textContent = `${k.elemente.length} stops. Next: Alt+→, back: Alt+←, end: Esc.`;
  hud.append(
    text,
    knopf("Back", () => schritt(-1)),
    knopf("Next", () => schritt(1)),
    knopf("End", ende),
  );
  k.wurzel.append(hud);
  document.addEventListener("keydown", taste, true);
  beendeDurchlauf = ende;
  schritt(1);
}

/** Schaltet einen Test ein oder aus. Unbekannte Kennungen tun nichts. */
export function schalte(id: string, an: boolean, kontext?: DurchlaufKontext): void {
  if (id === "walk") {
    if (an && kontext?.karte !== undefined && kontext.wurzel !== null && beendeDurchlauf === null) {
      angeschaltet.add("walk");
      durchlauf({ ...kontext, wurzel: kontext.wurzel, elemente: tabOrder(kontext.karte) });
    } else if (!an) beendeDurchlauf?.();
    return;
  }
  if (angeschaltet.has(id) === an) return;
  if (an) angeschaltet.add(id);
  else angeschaltet.delete(id);
  if (id === "spacing") schalteTextabstand(an);
  else if (id === "nocss") schalteOhneCss(an);
}

/** Stellt die Seite her, wie sie war. */
export function zuruecksetzen(): void {
  beendeDurchlauf?.();
  for (const id of [...angeschaltet]) schalte(id, false);
}
