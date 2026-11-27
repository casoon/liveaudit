/**
 * Die Tab-Reihenfolge eines Dokuments, aus dem DOM berechnet.
 *
 * Ohne Fokus zu bewegen: Die Seite bekommt kein `focus`/`blur` und bleibt, wie
 * sie ist. Die Reihenfolge folgt dem HTML-Standard — erst `tabindex` > 0
 * aufsteigend (bei Gleichstand in Baumreihenfolge), dann alle übrigen
 * erreichbaren Elemente in Baumreihenfolge. Die Karte ist die des Collectors und
 * folgt dem flachen Baum, also auch durch offene Shadow Roots.
 *
 * Grenzen: Der Inhalt eines Rahmens steht in dessen eigenem Dokument und zählt
 * dort; Radiogruppen werden nicht zusammengefasst. Ob ein Element dargestellt
 * wird, entscheidet der Aufrufer — hier zählt nur, ob die Tabtaste es erreicht.
 */

import { perTabErreichbar } from "./rendering.ts";

function tabindexOf(el: Element): number {
  const raw = el.getAttribute("tabindex");
  const wert = raw === null ? Number.NaN : Number(raw);
  return Number.isNaN(wert) ? 0 : wert;
}

export function tabOrder(idToElement: ReadonlyMap<number, Element>): Element[] {
  const erreichbar = [...idToElement.values()].filter(perTabErreichbar);
  const positiv = erreichbar.filter((el) => tabindexOf(el) > 0);
  // `sort` ist stabil: Bei gleichem `tabindex` bleibt die Baumreihenfolge.
  positiv.sort((a, b) => tabindexOf(a) - tabindexOf(b));
  return [...positiv, ...erreichbar.filter((el) => tabindexOf(el) <= 0)];
}
