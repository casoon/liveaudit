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
 * Nicht möglich aus der Seite heraus, und deshalb hier bewusst nicht
 * nachgebaut: `prefers-reduced-motion`, `forced-colors`, Browser-Zoom und
 * Viewport-Breite. Eine Nachahmung per CSS prüfte nicht, was die Seite auf
 * diese Einstellungen tut.
 */

/** WCAG 1.4.12: Zeilenhöhe 1,5, Absatzabstand 2, Zeichen 0,12, Wort 0,16 (je em). */
const TEXTABSTAND = `
  *{line-height:1.5!important;letter-spacing:.12em!important;word-spacing:.16em!important}
  p{margin-bottom:2em!important}
  liveaudit-inspector{line-height:normal!important;letter-spacing:normal!important;word-spacing:normal!important}
`;

const angeschaltet = new Set<string>();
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

/** Schaltet einen Test ein oder aus. Unbekannte Kennungen tun nichts. */
export function schalte(id: string, an: boolean): void {
  if (angeschaltet.has(id) === an) return;
  if (an) angeschaltet.add(id);
  else angeschaltet.delete(id);
  if (id === "spacing") schalteTextabstand(an);
  else if (id === "nocss") schalteOhneCss(an);
}

/** Stellt die Seite her, wie sie war. */
export function zuruecksetzen(): void {
  for (const id of [...angeschaltet]) schalte(id, false);
}
