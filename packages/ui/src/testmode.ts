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
 * Der Formulartest löst die Validierung aus, ohne zu senden, und zeigt je ungültigem
 * Feld, ob die Meldung mit ihm verbunden ist. Der Tastatur-Durchlauf bewegt den echten Fokus Schritt für Schritt über die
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
  elemente: readonly Element[];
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

const HUD_STIL =
  "position:fixed;left:50%;bottom:12px;transform:translateX(-50%);z-index:2147483647;" +
  "pointer-events:auto;background:#111;color:#fff;font:13px/1.4 system-ui,sans-serif;" +
  "padding:8px 12px;border-radius:6px;display:flex;gap:8px;align-items:center;" +
  "max-width:90vw;max-height:50vh;overflow:auto;flex-wrap:wrap";

function knopf(label: string, tat: () => void): HTMLButtonElement {
  const b = document.createElement("button");
  b.type = "button";
  b.textContent = label;
  b.addEventListener("click", tat);
  return b;
}

/** Die Anzeige unten; `ende` räumt auf und gibt den Fokus an den Knopf im Layer zurück. */
function anzeige(k: { wurzel: Element; fertig(): void }, id: string, inhalt: Node[]): () => void {
  const hud = document.createElement("div");
  hud.setAttribute("style", HUD_STIL);
  hud.append(...inhalt);
  k.wurzel.append(hud);
  const ende = (): void => {
    hud.remove();
    beendeDurchlauf = null;
    angeschaltet.delete(id);
    k.fertig();
    k.wurzel.querySelector<HTMLElement>(`#liveaudit-test-${id}`)?.focus();
  };
  beendeDurchlauf = ende;
  angeschaltet.add(id);
  return ende;
}

const verweisText = (feld: Element, attribut: string): string =>
  (feld.getAttribute(attribut) ?? "")
    .split(/\s+/)
    .map((i) => document.getElementById(i)?.textContent?.trim() ?? "")
    .filter(Boolean)
    .join(" ");

/**
 * `vorher` ist der Text hinter `aria-describedby` vor der Validierung. Blieb er
 * gleich, kann er ein Eingabehinweis sein oder eine Meldung, die schon dastand —
 * das entscheidet die Person. `aria-errormessage` gilt nur mit `aria-invalid`.
 */
const beschreibeMeldung = (feld: HTMLInputElement, vorher: string | undefined): string => {
  const ungueltig = feld.getAttribute("aria-invalid") === "true";
  const fehler = ungueltig ? verweisText(feld, "aria-errormessage") : "";
  const hinweis = verweisText(feld, "aria-describedby");
  const text = `“${(fehler || hinweis).slice(0, 50)}”`;
  let verbunden = `linked ${text}`;
  if (fehler === "" && hinweis === "") verbunden = "message not linked";
  else if (fehler === "" && hinweis === vorher)
    verbunden = `described by ${text}, unchanged by validation: error or hint?`;
  return `${beschreibe(feld)} — ${feld.validationMessage} — ${verbunden}; ${ungueltig ? "" : "not "}aria-invalid`;
};

/**
 * Löst die Validierung aus, ohne zu senden: `reportValidity()` zeigt die
 * Meldung des Browsers und fokussiert das erste ungültige Feld, wie es eine
 * Person erlebt. Die `invalid`-Handler der Seite laufen dabei. Die Auswertung
 * kommt kurz danach, damit Skripte ihre Fehlertexte setzen können.
 */
function formulare(k: { wurzel: Element; fertig(): void }): void {
  const text = document.createElement("div");
  let ende: () => void = () => {};
  ende = anzeige(k, "forms", [text, knopf("End", () => ende())]);
  const formulare = [...document.forms];
  if (formulare.length === 0) {
    text.textContent = "No form on this page. Nothing was checked.";
    return;
  }
  const vorher = new Map(
    formulare.flatMap((f) => [...f.elements].map((e) => [e, verweisText(e, "aria-describedby")])),
  );
  const erstes = formulare.find((f) => !f.checkValidity());
  erstes?.reportValidity();
  setTimeout(() => {
    const felder = formulare.flatMap((f) =>
      ([...f.elements] as HTMLInputElement[]).filter((e) => e.willValidate && !e.validity.valid),
    );
    text.replaceChildren(
      ...(felder.length === 0
        ? [`${formulare.length} form(s) valid.`]
        : felder.map((f) => {
            const zeile = document.createElement("div");
            zeile.textContent = beschreibeMeldung(f, vorher.get(f));
            return zeile;
          })),
    );
  }, 150);
}

function durchlauf(k: DurchlaufKontext & { wurzel: Element }): void {
  let i = -1;
  const text = document.createElement("span");
  text.setAttribute("style", "flex:1 1 20em");
  const schritt = (richtung: number): void => {
    const n = k.elemente.length;
    if (n === 0) return;
    i = (i + richtung + n) % n;
    const ziel = k.elemente[i] as HTMLElement;
    ziel.focus({ preventScroll: false });
    ziel.scrollIntoView?.({ block: "nearest" });
    // Im Shadow Root nennt `document.activeElement` nur den Host.
    const gelandet = (ziel.getRootNode() as Document | ShadowRoot).activeElement === ziel;
    text.textContent = `Stop ${i + 1} of ${n}: ${beschreibe(ziel)}${
      gelandet ? "" : " — focus did not land"
    }`;
  };
  let ende: () => void = () => {};
  const taste = (e: KeyboardEvent): void => {
    if (e.key === "Escape") ende();
    else if (e.altKey && e.key === "ArrowRight") schritt(1);
    else if (e.altKey && e.key === "ArrowLeft") schritt(-1);
    else return;
    e.preventDefault();
    e.stopPropagation();
  };
  text.textContent = `${k.elemente.length} stops. Alt+←/→, Esc.`;
  const raus = anzeige(k, "walk", [
    text,
    knopf("Back", () => schritt(-1)),
    knopf("Next", () => schritt(1)),
    knopf("End", () => ende()),
  ]);
  ende = () => {
    document.removeEventListener("keydown", taste, true);
    raus();
  };
  beendeDurchlauf = ende;
  document.addEventListener("keydown", taste, true);
  schritt(1);
}

/** Schaltet einen Test ein oder aus. Unbekannte Kennungen tun nichts. */
export function schalte(id: string, an: boolean, kontext?: DurchlaufKontext): void {
  if (id === "walk" || id === "forms") {
    if (an && kontext !== undefined && kontext.wurzel !== null && beendeDurchlauf === null) {
      const k = { ...kontext, wurzel: kontext.wurzel };
      if (id === "walk") durchlauf(k);
      else formulare(k);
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
