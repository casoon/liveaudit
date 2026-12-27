/**
 * Die Tab-Reihenfolge je Dokument, auch nach Nachscans im Live-Modus.
 *
 * Ein nachgescannter Teilbaum steht als eigener Eintrag in `documents`, seine
 * Elemente fehlen dafür im Eintrag des Dokuments. Je Eintrag gezählt bekämen
 * sie die letzten Nummern statt ihres Platzes. Hier kommen die Einträge eines
 * Dokuments wieder zusammen — sortiert werden nur die erreichbaren Elemente,
 * ein neuer Durchgang durch den Collector ist dafür nicht nötig.
 */

import { flatParent } from "@casoon/a11y-browser/collect";
import type { DocumentScan, ScanResult } from "@casoon/a11y-browser/scan";
import { tabOrder } from "@casoon/a11y-browser/taborder";

export interface TabFolge {
  /** Steht für das Dokument: Der Frame-Versatz ist für alle seine Einträge gleich. */
  scanned: DocumentScan;
  elements: Element[];
}

/** Vom Wurzelelement bis zum Element, im flachen Baum. */
function pfad(element: Element): Element[] {
  const kette: Element[] = [];
  for (let cur: Element | null = element; cur !== null; cur = flatParent(cur)) kette.unshift(cur);
  return kette;
}

function inBaumfolge(elemente: Element[]): Element[] {
  const pfade = new Map(elemente.map((el) => [el, pfad(el)]));
  return elemente.sort((a, b) => {
    const pa = pfade.get(a) ?? [];
    const pb = pfade.get(b) ?? [];
    let i = 0;
    while (i < pa.length && pa[i] === pb[i]) i++;
    const x = pa[i];
    const y = pb[i];
    if (x === undefined) return -1;
    if (y === undefined) return 1;
    // Geschwister im flachen Baum liegen im selben Baum und sind vergleichbar.
    return x.compareDocumentPosition(y) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1;
  });
}

export function tabFolgen(result: ScanResult): TabFolge[] {
  const gruppen = new Map<Document, DocumentScan[]>();
  for (const scanned of result.documents) {
    const doc = scanned.idToElement.get(0)?.ownerDocument;
    if (doc === undefined) continue;
    gruppen.set(doc, [...(gruppen.get(doc) ?? []), scanned]);
  }

  const folgen: TabFolge[] = [];
  for (const [erster, ...weitere] of gruppen.values()) {
    if (erster === undefined) continue;
    let elements = tabOrder(erster.idToElement);
    if (weitere.length > 0) {
      const alle = [...elements, ...weitere.flatMap((s) => tabOrder(s.idToElement))];
      // Noch einmal durch `tabOrder`: Es stellt positive `tabindex` voran.
      elements = tabOrder(new Map(inBaumfolge(alle).entries()));
    }
    folgen.push({ scanned: erster, elements });
  }
  return folgen;
}
