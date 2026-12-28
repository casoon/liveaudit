# Project State — LiveAudit

## Zweck

LiveAudit ist ein eingebetteter Accessibility Inspector für beliebige Webseiten
(WordPress, Astro, React, Vue, PHP, statisches HTML). Er wird selbst gehostet
und per Script-Tag eingebunden:

```html
<script type="module" src="/vendor/liveaudit/inspector.js"></script>
```

Das Script lädt die WASM-Analyse-Engine selbst nach und zeigt Befunde direkt auf
der untersuchten Seite an (Inspector-Layer), statt einen externen Report zu
erzeugen — das ist der Unterschied zu Lighthouse/klassischen Scan-Reports.

## Status (07.12.2026)

Zuletzt veröffentlicht: 0.4.1 (07.12.2026) mit `@casoon/a11y-wasm` 0.18.0
(versionierte Layout-Spalte); davor 0.4.0 (04.12.2026) mit Test-Modus,
Tab-Reihenfolge und visueller Prüfung (`@casoon/visual-wasm`)
(`npm/CHANGELOG.md`); der Stand darunter beschreibt die Veröffentlichung.

**LiveAudit ist veröffentlicht.** Das Repository liegt öffentlich unter
[github.com/casoon/liveaudit](https://github.com/casoon/liveaudit) unter MIT, die
Projektseite läuft auf <https://casoon.github.io/liveaudit/>. Seit 29.09.2026
steht es als [`@casoon/liveaudit`](https://www.npmjs.com/package/@casoon/liveaudit)
0.1.0 auf npm, seit 30.09.2026 in 0.2.0, zuletzt 0.4.1 mit `a11y-rules` 0.31.6 — die gebauten
Dateien aus `npm/`, zum Selbsthosten.

**LiveAudit ist lauffähig und auslieferbar.** Alle fünf Schritte aus
[build-plan.md](build-plan.md) sind gebaut: `pnpm build` erzeugt
`dist/inspector.js` und `dist/a11y_wasm_bg.wasm`, `LiveAudit.scan()` liefert
`Finding[]` mit den Rule-IDs aus `a11y-rules`, `LiveAudit.show()` legt den
Inspector-Layer über die Seite — Rahmen, Marker mit Popover und eine
Seitenleiste —, und ohne ausdrückliche Freischaltung ist das Script inert.
`examples/inspector.html` zeigt den Layer, `examples/csp.html` den CSP-Pfad.

**Die sichtbaren Texte sind englisch** — die des Layers ebenso wie die
Befundtexte aus `a11y-rules`. Der Kern kann seit 0.12 auch Deutsch, aber nur mit
dem Feature `de`; `@casoon/a11y-wasm` baut ohne es, die deutschen Texte kommen
also gar nicht erst in das ausgelieferte Modul. Code, Kommentare und diese Doku
bleiben deutsch; die Regel steht in [decisions.md](decisions.md).

**Die Seitenleiste weist nach, dass gescannt wurde**, und zeigt das
**Seitengewicht** — beides weiter unten. Ohne den Nachweis sah ein Scan ohne
Befund aus wie ein Werkzeug, das nicht lief; aufgefallen auf geographia.eu, das
LiveAudit über einen eigenen Schalter einbindet.

Die Beispielseiten rufen **`enable()`** und umgehen das Flag damit bewusst —
sie sind der programmgesteuerte Fall aus [decisions.md](decisions.md). Ein
Script-Tag auf `dist/inspector.js` allein legt kein globales `LiveAudit` an;
wer sich darauf verlässt, bekommt einen `ReferenceError` statt einer Erklärung.

| | Stand |
|---|---|
| Konzept und Architekturentscheidungen | fertig, siehe [decisions.md](decisions.md) |
| Performance-Messung | fertig, siehe [../spike/ERGEBNIS.md](../spike/ERGEBNIS.md) |
| Gemeinsamer Kern in barrierlab | **veröffentlicht**, vier `a11y-*`-Crates auf crates.io (hier gebündelt: `@casoon/a11y-wasm` 0.18.0, `a11y-rules` 0.31.6): Geltungsbereich je Regel, Checkliste `manual/*`, heuristische Tier-3-Regeln |
| Schritt 1 — Monorepo-Grundgerüst | **fertig** |
| Schritt 2 — DOM Collector | **fertig**, seit der Auslagerung als `@casoon/a11y-browser` aus barrierlab |
| Schritt 3 — WASM-Schicht (Rule Engine angebunden) | **fertig**, seit 23.09.2026 als `@casoon/a11y-wasm` ausgelagert |
| Schritt 4 — `packages/ui` (Inspector-Layer) | **fertig** |
| Schritt 5 — Auslieferungsmodell | **fertig** |
| Veröffentlichung | **fertig** — öffentliches Repository, Projektseite live |

## Was gebaut ist

```
packages/
├── browser/    TypeScript: DOM Collector, Scan-Treiber, Element-Identität
├── ui/         TypeScript + CSS: Inspector-Layer im Shadow Root
└── liveaudit/  Einstiegspaket: globale API, Bundler-Einstieg
```

Die WASM-Schicht liegt nicht mehr hier: `@casoon/a11y-wasm` bringt Arena-Adapter
und Regel-Engine als fertiges Artefakt mit, dieses Repository baut kein Rust.

Die Abhängigkeiten laufen in eine Richtung: `liveaudit → ui → browser → core`.
Das Einstiegspaket ist bewusst getrennt — läge die öffentliche API in
`browser`, entstünde ein Zyklus, weil sie `show()`/`hide()` aus `ui` braucht,
während `ui` seinerseits auf `browser` aufbaut.

- **`@casoon/a11y-wasm`** (externes Paket, Quelle in
  [barrierlab](https://github.com/casoon/barrierlab)) enthält **keine eigenen
  Regeln**. Es implementiert
  `a11y_dom::Document`/`Node` über der spaltenweisen Arena und
  `a11y_dom::Semantics` über `accname`. Einstieg ist
  `a11y_rules::run_with_semantics`; der `accname::IdIndex` entsteht **einmal je
  Scan** in `SemanticArena`, nicht je Knoten.
- **`@casoon/a11y-browser`** (npm, Quelle `packages/a11y-browser` in barrierlab) setzt
  `spike/harness/collect2.js` in TypeScript um und
  ergänzt die drei in [decisions.md](decisions.md) entschiedenen Punkte: offene
  Shadow Roots als flacher Baum, iframes als eigene Scans, Ausschluss des Hosts
  `<liveaudit-inspector>`.
- **`packages/liveaudit`** bündelt beides zur öffentlichen API: `init()`,
  `scan()`, `show()`, `hide()`, `isVisible()`, plus das globale `LiveAudit`-
  Objekt. Hierauf zeigt der Bundler.
- **`packages/ui`** baut den Inspector-Layer in genau einem Host
  `<liveaudit-inspector>` als letztes Kind von `<body>`, mit eigenem Shadow Root,
  `position: fixed` und `pointer-events: none`. Drei Darstellungsvarianten:
  Rahmen für Elemente ab 34 × 18 px, Marker plus Popover für jeden Befund,
  Seitenleiste mit Gruppierung nach dem Präfix der Rule-ID. Die vierte Variante
  (Tab-Reihenfolge) ist gebaut, siehe unten; sie ist berechnet, nicht gemessen. Kein Framework zur
  Laufzeit — eigenes DOM im Shadow Root.

  **Die Seitenleiste dockt an jede der vier Kanten an** und ist in der Größe
  verstellbar; beides wird in `localStorage` gemerkt. Welche Kante frei ist,
  weiß nur der Prüfende: Eine Seite mit fixierter Kopfzeile verträgt kein
  Andocken oben, eine mit rechter Sidebar keines rechts. Quer angedockt
  verteilt sich die Liste über ein Grid statt über CSS-Spalten — Spalten
  fließen bei fester Höhe zur Seite und erzwängen waagerechtes Scrollen durch
  eine Befundliste.

  Der Ziehgriff ist `role="separator"` mit `tabindex` und reagiert auf
  Pfeiltasten. Ein Griff, der nur auf Ziehen reagiert, wäre in einem
  Prüfwerkzeug für Barrierefreiheit ein eigener Befund.

  Die Marker weichen der Leiste an **jeder** Kante aus, nicht nur rechts: ein
  fokussierbares, aber verdecktes Bedienelement wäre selbst ein Befund.
  **Die Leiste ist verdichtet** (26.11.2026): Kategoriegruppen sind `<details>` mit
  der `<h3>` im `<summary>` — anfangs alle offen, der Zuklappzustand liegt nur im
  Speicher (`closedGroups`), nicht in `localStorage`. Ein Textfeld filtert über
  Rule-ID und Meldung, entprellt (200 ms), und greift in `visible`, nicht in
  `buildItems()`; die Markernummern bleiben stabil. Die vier Zähler sind zugleich
  die Zustandsfilter: `<button aria-pressed>` mit sichtbarem Erklärtext, `UNTESTED`
  gleichrangig neben `FAIL`. Der Balken-Renderer, dünne helle Trennlinien und
  Zeilen-Virtualisierung sind bewusst nicht übernommen.
  **Tab-Reihenfolge als Ansicht** (27.11.2026): Ein Schalter in der Kopfzeile
  nummeriert die per Tab erreichbaren Elemente auf der Seite (`.tabno`, obere
  rechte Ecke; Marker sitzen links). Die Reihenfolge rechnet
  `@casoon/a11y-browser/taborder` aus dem DOM — positives `tabindex` aufsteigend,
  dann Baumreihenfolge — **ohne Fokus zu bewegen**, anders als die Fokus-Messung.
  Gegen echte Tab-Drücke geprüft (`taborder.spec.ts`, Chromium; WebKit tabt
  standardmäßig nur zu Formularfeldern und ist ausgenommen). Grenzen: Rahmeninhalt
  zählt im eigenen Dokument, Radiogruppen nicht zusammengefasst. Die Leiste behält
  den Fokus auf dem bedienten Element, wenn sie neu zeichnet.
- **Element-Identität** läuft über `WeakMap<Element, NodeId>` plus
  `Map<NodeId, Element>`. In den geprüften Teilbaum wird nichts geschrieben —
  auch nicht vom Layer, der ausschließlich über `getBoundingClientRect()`
  positioniert.

Die öffentliche API ist `LiveAudit.init()`, `scan()`, `show()`, `dock()`,
`hide()` und `isVisible()`. `show(root, { rendering, dock })` schaltet den
Tier-3-Durchgang ein und wählt die Kante; `dock(seite)` wechselt sie ohne neuen
Scan.

Eine Einschränkung, die zum Andocken gehört: Eine angedockte Leiste liegt über
dem Seiteninhalt an dieser Kante und fängt dort Klicks ab. Das ist kein Fehler,
sondern der Preis dafür, dass sie bedienbar ist — deshalb vier Kanten zur
Wahl.

## Gemessen (18.09.2026, Chromium, Apple Silicon)

Collector über `spike/corpus/`, Median aus fünf Läufen nach einem Warmlauf —
dasselbe Vorgehen wie im Spike. Reproduzierbar über `examples/bench.html`.

| Seite | Knoten | TreeWalker | LiveAudit | `collect2.js` | ERGEBNIS.md |
|---|---:|---:|---:|---:|---:|
| wordpress-news | 1.244 | ✓ | 6,8 | 4,2 | 4 |
| mdn-document | 5.378 | ✓ | 3,4 | 2,7 | 16 |
| whatwg-parsing | 31.026 | ✓ | **18,9** | 13,3 | 79 |
| tc39-ecma262 | 419.252 | ✓ | 264,2 | 235,9 | 274 |
| whatwg-full | 723.613 | ✓ | 509,3 | 424,2 | 466 |

Die Knotenzahl der Arena stimmt auf allen fünf Dokumenten **exakt** mit einem
`TreeWalker`-Zähllauf überein.

Zwei Lesarten sind wichtig:

- **Gegen die Vorlage gemessen, nicht gegen die Tabelle.** Die Zahlen aus
  `ERGEBNIS.md` stammen von einem anderen Lauf; derselbe `collect2.js` ist heute
  auf dieser Maschine deutlich schneller. Aussagekräftig ist der Vergleich
  LiveAudit gegen `collect2.js` im selben Browser: **rund 1,3–1,4×**. Das ist der
  Preis für die Identitätszuordnung je Element und die Verzweigungen für Shadow
  DOM, Frames und Host-Ausschluss — Funktionalität, die der Spike nicht hatte.
- **Bei 31.000 Knoten liegt der Collector bei 18,9 ms** gegen die 79 ms, an denen
  er zu messen war. Keine Verschlechterung.

Eine Warnung aus dem Bau: Der Parent-Stack **muss** ein `Int32Array` bleiben. Ein
gewöhnliches `Array` an dieser Stelle kostete bei 723.000 Knoten das Fünffache
(2.451 ms statt 509 ms). Die Optimierungen aus `collect2.js` sind gemessen und
nicht verhandelbar.

## Der Inspector-Layer, gemessen (18.09.2026, Chromium)

Die harten Vorgaben aus [decisions.md](decisions.md) sind messbar. Gemessen
über `examples/inspector.html` (30 Elemente im Prüfbereich, 16 Befunde), jeweils
unmittelbar vor und nach `LiveAudit.show()` im selben Lauf:

| Kriterium | vorher | nachher |
|---|---:|---:|
| Attribute und Klassen an `<body>` | unverändert | unverändert |
| Kinder von `<body>` | 8 | 9 (der Host) |
| `documentElement.scrollHeight` | 2.457 | 2.457 |
| Markup des Prüfbereichs | identisch | identisch |
| `getBoundingClientRect()` verschoben | — | **0 von 30** |

Dazu: `document.elementFromPoint()` auf einer Schaltfläche der Seite liefert bei
offenem Layer die Schaltfläche, nicht den Layer; ein echter Klick daneben zählt
auf der Seite hoch. Genau ein Host im Dokument, letztes Kind von `<body>`,
`position: fixed`, `pointer-events: none`. Nach `hide()` ist kein Host mehr im
Dokument.

**Selbsttest.** Der Layer, mit dem eigenen Scanner über seinen Shadow Root
geprüft, lieferte zuerst drei Befunde. Einer war echt: `aria/reference-missing`
— das Popover trug `aria-labelledby` auf eine Überschrift, die es erst nach dem
Öffnen gibt. Behoben; die Referenz wird jetzt beim Öffnen gesetzt und beim
Schließen entfernt.

Mit `a11y-rules` 0.8.0 sind es acht Befunde über 560 Knoten — und **alle acht
sind dokumentweite Regeln auf einem Fragment**: `document/title-missing`,
`zoom/viewport-missing`, `headings/h1-missing`, die vier `landmarks/*` und
`keyboard/skip-link-missing`. Der Layer ist kein Dokument. Eine `<h1>` im Shadow
Root würde in der Seite mit deren eigener konkurrieren, die Panel-Überschrift
bleibt deshalb `<h2>`.

Entscheidend ist, was **nicht** darunter ist: kein einziger Befund an einem
Element. Andockschaltflächen, Ziehgriff und Kopfleiste tragen alle einen Namen.

## Was Tier 3 kostet (20.09.2026, Chromium, Apple Silicon)

Die Frage, was ein Durchgang mit Layout und berechneten Stilen kostet, war vor
dem Bau der Kontrastprüfung zu beantworten. Reproduzierbar über
`examples/tier3.html`.

Gemessen wird in einem **iframe mit echtem Layout**: An einem
`DOMParser`-Dokument liefern `getComputedStyle()` und
`getBoundingClientRect()` leere Werte und kosten nichts. Jeder Durchgang wird
kalt gemessen — Stil und Layout werden vorher über eine Breitenänderung am
`<html>`-Element verworfen.

| Seite | Elemente | Collector | rects kalt | Stil kalt | Hintergrund naiv | Hintergrund memo | Tier 3 gesamt |
|---|---:|---:|---:|---:|---:|---:|---:|
| wordpress-news | 658 | 0,9 | 1,2 | 1,6 | 2,3 | **1,3** | 4,1 |
| mdn-document | 2.679 | 2,9 | 3,6 | 3,2 | 13,5 | **1,9** | 8,7 |
| whatwg-parsing | 13.649 | 16,7 | 16,9 | 11,8 | 41,2 | **7,9** | **36,6** |
| tc39-ecma262 | 179.448 | 257,3 | 227,7 | 147,9 | 934,5 | **111,4** | 487,0 |
| whatwg-full | 334.391 | 482,5 | 378,1 | 358,2 | 713,9 | **231,2** | 967,5 |

Drei Befunde:

- **Die Warnung im Plan war berechtigt, aber die Ursache ist behebbar.** Die
  naive Hintergrund-Traversierung ist überall der größte Einzelposten — bei
  `tc39-ecma262` mit 934 ms mehr als das Dreifache des gesamten übrigen
  Tier-3-Aufwands. Sie läuft über dieselben Vorfahren immer wieder. Mit einer
  Merkliste je Element fällt sie auf **111 ms, also um das 8,4-fache**. Das ist
  keine Optimierung für später, sondern die Bedingung dafür, dass Tier 3
  überhaupt tragbar ist.
- **`getComputedStyle()` kostet pro Aufruf, nicht pro Layout.** Der warme Wert
  ist auf den großen Dokumenten so hoch wie der kalte (148,0 gegen 147,9 ms bei
  `tc39-ecma262`). Der Hebel ist die **Zahl der Aufrufe**, nicht das Bündeln von
  Lesezugriffen. Bei `getBoundingClientRect()` ist es umgekehrt: warm rund die
  Hälfte von kalt — dort zahlt sich aus, alle Rechtecke in einem Durchgang zu
  lesen, ohne dazwischen zu schreiben.
- **Tragbar, aber nicht gratis.** Mit Merkliste kostet Tier 3 das **1,9- bis
  4,6-fache** des Collectors. An dem Dokument, an dem der Spike zu messen war
  (`whatwg-parsing`), sind das **36,6 ms zusätzlich zu 16,7 ms** — ein
  vollständiger Scan mit Kontrast bleibt dort unter 55 ms. Der Vollscan im
  Live-Modus bleibt damit weiterhin ausgeschlossen; für den Einzelscan reicht es.

## Tier 3 ist angebunden: Kontrast

`a11y-rules` 0.7.0 bringt `contrast/text-insufficient` (WCAG 1.4.3) und
`contrast/text-undetermined`. LiveAudit bedient sie über:

- **`rendering.ts` in `@casoon/a11y-browser`** — ein **eigener Durchgang** nach dem
  Collector. Getrennt, weil er nach der Messung oben das 1,9- bis 4,6-fache
  kostet und nicht zu jedem Scan gehört. Er löst den **effektiven** Hintergrund
  über die Vorfahren auf, mit der Merkliste, ohne die Tier 3 nicht tragbar wäre.
- **`rendering.rs` in `@casoon/a11y-wasm`** — `RenderArena` erfüllt `Document`,
  `Semantics` und `Rendering` und ruft `a11y_rules::run_full`. Das Modul rechnet
  nichts aus; es reicht durch, was der Collector gesammelt hat.
- **`LiveAudit.scan(root, { rendering: true })`** schaltet ihn ein. Ohne ihn
  laufen die Kontrastregeln nicht und stehen mit `capability_missing` unter
  „Rules that did not run" — nicht als `PASS` und nicht durch Schweigen.

**Der Aufstieg folgt dem flachen Baum, nicht `parentElement`.** An der
Shadow-Grenze endet `parentElement`, und an einem geslotteten Element zeigt es
in den Licht-DOM, während der Browser dort zeichnet, wo der Slot steht. Beides
endete in der Annahme „Weiß" — belegt am 20.09.2026 in
`tests/browser/fixtures/kontrast-shadow.html`: dunkler Text auf dunklem Host
wurde **gar nicht gemeldet** (1,3:1 als 14:1 gerechnet), heller Text auf
demselben Host zu Unrecht. Der Durchgang nimmt jetzt denselben Weg wie der
Collector — `assignedSlot`, sonst der Host des Shadow Roots, sonst
`parentElement`.

**Farben in jedem Farbraum.** Chrome liefert berechnete Farben in dem Raum, in
dem sie geschrieben wurden — `oklch()`, `lab()`, `color(…)`. Gelesen wurde
anfangs nur `rgb()`; ein oklch-Hintergrund galt damit als durchsichtig, und der
Aufstieg endete beim Weiß des Dokuments. Im dunklen Thema von barrierlab.eu
blieb so eine absichtlich eingebaute Kontrastbarriere stumm (Issue #2). Was
nicht `rgb()` ist, malt der Durchgang jetzt auf eine 1×1-`OffscreenCanvas` und
liest das Pixel in sRGB zurück — einmal je Wert, nicht je Element. Und ein
Wert, der sich trotzdem nicht lesen lässt, beendet den Aufstieg als „nicht
bestimmbar", statt als durchsichtig übergangen zu werden.

Was der Collector nicht auf eine Farbe reduzieren kann — Hintergrundbild,
Verlauf, `background-blend-mode`, teildurchsichtiger Hintergrund über einem
Vorfahren —, liefert er als „nicht bestimmbar". Die Regel meldet dann
`contrast/text-undetermined` mit `UNTESTED`. Eine Prüfung gegen geratenes Weiß
erzeugte ein `PASS`, auf das sich jemand verlässt.

Belegt an `examples/contrast.html` mit fünf bekannten Fällen: 2,85:1 fällt auf,
4,54:1 besteht, 3,5:1 besteht bei großem Text, der Verlauf wird `UNTESTED`,
`display: none` wird gar nicht erst geprüft. Alle fünf treffen, und mit
eingeschaltetem Durchgang ist `rules_not_run` null.

**Layout und Geometrie für die Heuristiken.** Seit `a11y-rules` mit den
heuristischen Tier-3-Regeln (liveaudit#6) liest derselbe Durchgang aus dem
ohnehin geholten Stil `flex-direction`, `order`, `min-width`, `cursor` und
`position`, einmal je Scan `document.getAnimations()`, und nur an
Bedienelementen `getBoundingClientRect()` samt `elementFromPoint()` für die
Verdeckung — Geometrie je Knoten kostete so viel wie der ganze Collector.
Fixierte und klebende Leisten werden gegen `scroll-padding-top` gehalten. Die
Spalten gehen über `Scan.withLayout()` an `@casoon/a11y-wasm`. Alle diese
Regeln melden `REVIEW`, nie `FAIL`.

**Fokus-Sichtbarkeit ist ein eigener Durchgang** (`scan(root, { rendering:
true, focus: true })`). Er fokussiert jedes erreichbare Element einmal mit
`focusVisible: true` und `preventScroll` und vergleicht Rahmen, Schatten,
Ränder, Hintergrund und Text vor und nach dem Fokus. Das ist die erste Phase,
die den Zustand der Seite verändert — die Seite bekommt `focus`/`blur` und
kann darauf reagieren —, deshalb nur auf Wunsch, und danach steht der Fokus
wieder, wo er stand. Ohne ihn steht `focus/indicator-unmeasured` als
`UNTESTED` im Bericht.

**Checkliste.** Was keine Maschine entscheiden kann (Untertitel, Qualität von
Alt-Texten, Fehlermeldungen, Zeitbegrenzung …), steht seit liveaudit#7 je
Seite und Kriterium einmal als `UNTESTED` unter `manual/*` — auch auf einer
einwandfreien Seite. „No findings" erscheint deshalb nur noch auf Seiten ohne
Text, Links, Bilder und Felder.

**Gemessen an barrierlab.eu (30.09.2026, 237 Seiten).** Vor den Änderungen
992 falsche `FAIL` an versteckten Elementen und 33.682 `UNTESTED` durch nicht
gelesene oklch-Farben; danach auf der intakten Seite keine `FAIL`, 14
`links/ambiguous-name` und 28 `targets/size` als `REVIEW`. Die absichtlich
eingebauten Barrieren Kontrast (auch im dunklen Thema), Labels, versteckte
Links, Reihenfolge, Bewegung, Reflow, Verdeckung und Fokus werden gemeldet.
Nicht erkannt: die Klick-Attrappen „Search"/„Reject" — ihr Handler hängt per
JavaScript, ohne `cursor: pointer` und ohne `onclick`, und das sieht keine
Seite von innen.

## Bundle-Größe

`dist/inspector.js` 57,8 KB roh / **20,4 KB gzip**, `dist/a11y_wasm_bg.wasm`
197,6 KB roh / **92,4 KB gzip**. Gesamt 112,8 KB gzip (30.09.2026, `a11y-rules`
0.13.0 über `@casoon/a11y-wasm` 0.3.0). Das JavaScript liegt damit bei
**82 % seiner Grenze von 25 KB** — das Seitengewicht hat 2,4 KB gekostet, davon
rund 1,4 KB die Messung selbst, der Rest Tabelle, CSS und Hinweise. Die Grenze
wurde dafür am 29.09.2026 von 20 auf 25 KB angehoben, siehe
[decisions.md](decisions.md).

**Stand 27.12.2026:** `inspector.js` **25,3 KB gzip** (97 % von 26 KB), `testmode.js` 1,9 KB, `weight.js` 4,0 KB
(Grenze 5 KB) mit `page_resources_wasm_bg.wasm` 23,0 KB (Grenze 24 KB). Das Plugin in `scripts/bundle.js`
minifiziert das Stylesheet; der Inhalt des Abschnitts „Page weight" liegt in `weight.js` statt im Kern.

**Stand 07.12.2026:** `@casoon/a11y-wasm` 0.18.0: WASM 486,5 KB roh / **203,3 KB gzip** (97 % von 210 KB), `inspector.js` **25,5 KB gzip** (98 % von 26 KB), `visual_wasm_bg.wasm` 100,2 KB gzip (91 % von 110 KB).

**Stand 01.12.2026:** `inspector.js` **25,0 KB gzip** (96 % von 26 KB; Grenze am 01.12.2026 von 25 auf 26 KB angehoben), `testmode.js` 2,0 KB gzip (eigenes Budget 3 KB, am 01.12.2026 von 2 auf 3 KB angehoben), nach dem Formulartest.

**Stand 26.11.2026:** `inspector.js` **23,9 KB gzip** (96 %). Der Build entfernt die
Kommentare aus dem Stylesheet-String (Plugin in `scripts/bundle.js`), das hat die
Verdichtung der Seitenleiste mehr als ausgeglichen.

**Stand 17.11.2026 (später):** mit `@casoon/a11y-wasm` 0.17.0 und der Wiedergabe-Messung liegt das
WASM bei 486,4 KB roh / **203,2 KB gzip** (97 % von 210 KB, `a11y-wasm` 0.17.5), `inspector.js` bei **25,0 KB gzip** (96 % von 26 KB).

**Stand 17.11.2026:** mit `@casoon/a11y-wasm` 0.16.1 (`a11y-rules` 0.30.11) liegt das
WASM bei 467,4 KB roh / **195,0 KB gzip**, `inspector.js` bei 21,6 KB gzip; die Grenze für das WASM steht
bei 200 KB (97,5 %), siehe [decisions.md](decisions.md).

**Stand 09.11.2026:** mit `@casoon/a11y-wasm` 0.15.2 (`a11y-rules` 0.28.3, 169
Regelkennungen) liegt das WASM bei 405,4 KB roh / **169,3 KB gzip**, die Grenze
wurde auf 180 KB angehoben (94 %), siehe [decisions.md](decisions.md). Die
folgenden Zahlen sind der Stand vom 30.09.2026.

**Das WASM lag bei 92 % seiner Grenze von 100 KB.** Der Sprung von 80,9 auf
92,4 KB kommt aus der Sicht je Geltungsbereich (+2,5 KB), der Checkliste und
den acht Heuristiken (+9 KB). Der nächste Regelausbau stößt an die Grenze.

Der Zuwachs des WASM von 63,1 auf 79,5 KB verteilt sich auf `a11y-rules` 0.7.0
(Tier 3 samt Kontrastregeln) und 0.8.0 (neun Strukturregeln: Landmarks,
Sprunglink, ARIA-Pflichtattribute, `zoom/viewport-missing`,
`headings/h1-multiple`). `a11y-rules` 0.12 liefert Befundtexte auch auf
Deutsch; die deutschen Vorlagen hängen dort am Feature `de`, und
`@casoon/a11y-wasm` baut ohne es — LiveAudit gibt nur Englisch aus. Übrig
bleiben +0,8 KB für das neue `ids/duplicate`. Das Modul liegt damit bei
**81 % der Grenze von 100 KB** — bei 19 KB Luft wird der nächste Tier-Ausbau
sie zum Thema machen.

Der Inspector-Layer kostet **+7,4 KB gzip** am JavaScript (vorher 3,6 KB).

Das liegt deutlich über den 22 KB gzip aus dem Spike. Der Unterschied ist nicht
die WASM-Grenze, sondern der Inhalt: Der Spike trug eine eigene Arena plus 20
einfache Regeln, hier stecken der vollständige `a11y-rules`-Bestand und die
Namensberechnung aus `accname` drin.

**Das Budget wird im Build erzwungen** — `scripts/bundle.js` bricht ab bei mehr
als 26 KB gzip für `inspector.js` oder 210 KB gzip für das WASM-Modul. Die
WASM-Grenze wurde am 19.09.2026 von 80 auf 100 KB, am 09.11.2026 auf 180 KB, am 17.11.2026 auf 200 KB, am 02.12.2026 auf 210 KB angehoben, die für das
JavaScript am 29.09.2026 von 20 auf 25 KB und am 01.12.2026 auf 26 KB; die Begründungen stehen in
[decisions.md](decisions.md). `serde-wasm-bindgen` bleibt damit an der
Grenze, und der Layer kommt mit, statt nachgeladen zu werden.

## Was ein „sauberes" Dokument heißt

Seit `a11y-rules` 0.8.0 genügt ein bloß wohlgeformtes Dokument nicht mehr, um
befundfrei zu bleiben. Landmarks, Sprunglink und Viewport-Angabe sind eigene
Erwartungen. Die Testvorlagen tragen sie deshalb ausdrücklich — das ist kein
Testartefakt, sondern der Punkt.

Die beiden Achsen tragen den Unterschied: `landmarks/main-missing` ist `FAIL`,
weil eine Seite eine main-Landmark braucht. `landmarks/navigation-missing`,
`banner-missing`, `contentinfo-missing`, `headings/h1-multiple` und
`keyboard/skip-link-missing` sind `REVIEW` — eine Seite darf ohne Navigation
auskommen, mehrere `h1` sind in HTML zulässig, und ein Sprunglink lässt sich
nur über Linktext und Klassennamen erraten.

## Stack

- **Kein Rust hier**: die WASM-Schicht kommt als `@casoon/a11y-wasm`
- **TypeScript** für Collector und UI, kein Framework zur Laufzeit
- **esbuild** bündelt zu `dist/inspector.js`, daneben liegt
  `dist/a11y_wasm_bg.wasm` aus dem Paket; das WASM lädt sich über
  `new URL(..., import.meta.url)` selbst nach
- **Node ≥ 22**, pnpm-Workspace, **Biome** für Lint und Format
- Ein `tsconfig.json` an der Wurzel prüft alle Pakete; TypeScript-Projekt-
  referenzen gibt es bewusst nicht
- Tests: `node --test` mit **jsdom** für Collector
  und Scan, **Playwright** für den Inspector-Layer — siehe unten. Der
  Arena-Adapter wird in `@casoon/a11y-wasm` getestet, nicht hier.

## Nachweis des Scans

Unter den vier Zählern steht, was der letzte Scan getan hat: „42 nodes scanned ·
39 rules ran · 2 did not run · last scan 19:54:52", bei Frames zusätzlich die
Zahl der Dokumente. Im Live-Modus zeigt die Uhrzeit, dass nachgescannt wird.
Ohne Befund steht „No findings. The scan ran" statt des Filtersatzes „No finding
in the selected states", der nur noch kommt, wenn Befunde ausgeblendet sind.

Die Zählung ist eine Statusmeldung (`role="status"`), die Uhrzeit liegt bewusst
außerhalb — sonst sagte ein Screenreader im Live-Modus bei jedem Nachscan die
Zeit an. `scanEvidence()` in `packages/ui/src/model.ts`.

## Seitengewicht

`@casoon/a11y-browser/weight` liest die Messwerte des Browsers (Resource und
Navigation Timing) und zeigt sie als aufklappbaren Abschnitt am Ende der Leiste:
Anfragen und Größe je Art — HTML, CSS, JavaScript/WASM, Bilder, Fonts, Audio/Video,
Sonstiges —, Inline-CSS und -JS (als Teil des HTML, nicht doppelt gezählt),
Summe, Anteil anderer Herkünfte, dazu TTFB, DOMContentLoaded, Load, LCP und CLS.

Im Kern steht nur die Zusammenfassung. Den Inhalt zeichnet `dist/weight.js`
(`packages/ui/src/weight.ts`), geladen beim ersten Aufklappen, zusammen mit
`@casoon/page-resources-wasm` (barrierlab, `web-checks`):

- **Andere Herkünfte nach Kategorie und Anbieter.** Die Liste kommt aus `web-checks`;
  ein Host, der dort fehlt, steht mit seinem Namen unter „Unknown".
- **Was im `<head>` den Aufbau anhält**, nach den Attributen. Zwei Fälle weiß nur der
  Browser: Per Skript eingefügte Skripte sind asynchron (`async` als Eigenschaft), und
  ein Stylesheet, das erst nach dem Laden von `print` auf `all` wechselt, meldet
  Chromium als `non-blocking`. Browser ohne `renderBlockingStatus` nennen es mit.
- **Lief die Einordnung nicht, steht „Not checked" da** — kein „nichts gefunden".

Für die Zahlen gilt:

- **Größe ist die komprimierte Body-Größe** (`encodedBodySize`). Sie bleibt bei
  einem Cache-Treffer erhalten, die übertragene Größe wäre dann 0.
- **Unbekannt statt null.** Dateien fremder Herkunft ohne `Timing-Allow-Origin`
  melden keine Größe; sie stehen als „unknown" neben der Summe, nicht als 0 in ihr.
- **Nur Geladenes zählt**, ein voller Puffer (250 Einträge) wird ausgewiesen,
  LCP und CLS stehen dort auf „not measured", wo der Browser sie nicht misst.
- **LiveAudit rechnet sich heraus**: Bundle, nachgeladene Teile und WASM-Module meldet das
  Einstiegspaket über `import.meta.url` an den Layer.
- **Nur Zahlen, keine Grenzwerte.** Ein Budget, gegen das gemessen wird, teilt
  sich LiveAudit mit auditmysites `[budgets]` — das gehört an eine gemeinsame
  Stelle, siehe [build-plan.md](build-plan.md).

Gemessen wird bei jedem neuen Ergebnis, im Live-Modus also mit jedem Nachscan —
ein Bild, das beim Scrollen nachlädt, erscheint dann.

## Visuelle Prüfung

`scan`/`show`/`watch` mit `visual: true | { screenshot, locale }` lassen die Pixel- und
Layoutregeln aus `@casoon/visual-wasm` (`visual/*`, barrierlab) laufen. Das Paket
liegt in `dist/visual.js` plus `visual_wasm_bg.wasm` und wird erst beim ersten
Aufruf geladen (`loadVisual` in `packages/liveaudit/src/index.ts`, wie
`testmode.js`); `inspector.js` trägt nur den Lader, der Start von
`@casoon/a11y-wasm` ist unverändert. Eigenes Budget in `scripts/bundle.js`.

- **Spalten** (`@casoon/a11y-browser/visual`, `collectVisual`): Elemente mit
  eigenem Text, Bedienelemente und Bilder im sichtbaren Bereich, Boxen aus
  `getBoundingClientRect` (Ursprung des Screenshots bei 0, 0), Flags nach der
  Tabelle des Pakets (Text, bedienbar, Bild, fest/sticky, `overflow` clippt,
  zweidimensional — Letzteres für Datentabellen: `<table>` ohne
  `role=presentation|none` mit `th` oder `caption`).
  **Paint-Reihenfolge:** für Text- und Bedienboxen, die nicht fest sind, liefert
  `elementsFromPoint` an fünf Punkten (Mitte, Ecken eingerückt um
  `min(2, w/4, h/4)`, auf den Viewport beschnitten) den obersten Knoten, abgebildet
  auf die nächste Vorfahrbox (`topNodeCounts`, `topNodeIdx`). Damit läuft
  `visual/fixed-obscures-content`; ohne Treffertest wäre sie `capability_missing`.
  Die Elementkennung ist der Arena-Index, die Befunde lösen sich damit wie alle
  anderen auf ihr Element auf.
- **Screenshot liefert der Host.** Ein Script-Tag kann keinen aufnehmen. Eine
  Erweiterung reicht `chrome.tabs.captureVisibleTab` (eine `data:`-URL) durch
  `visual.screenshot`; RGBA, `Blob` und `ImageBitmap` gehen auch. Fehlt er oder
  ist er nicht lesbar (verseuchtes Canvas), läuft `runAuditGeometry`: Die
  Pixelregeln stehen als `capability_missing` unter „Regeln ohne Lauf", der Grund
  in `DocumentScan.visual.screenshotError`. Lädt das Paket nicht,
  steht der Grund in `DocumentScan.visualError`; der Regelbestand bleibt gültig.
- **Grenzen:** nur das Hauptdokument (Frame-Inhalte brauchen einen Versatz),
  nur der sichtbare Bereich, keine Wiederholung im Live-Modus. Die
  Hintergrund-Kontrastregeln aus `rendering.ts` bleiben, wie sie sind:
  `sampleBackdrops` liefert Luminanzen, die `@casoon/a11y-wasm` noch nicht
  entgegennimmt, ersetzt also nichts davon. Overlay: LiveAudit hat den
  Inspector-Layer mit eigenen Markern, `renderOverlayLayer` wird nicht benutzt.
- **Abhängigkeit:** `@casoon/visual-wasm` `^0.1.0` von npm.
- Nachweis: `tests/browser/visuell.spec.ts` (Chromium, echter Screenshot).

## Live-Modus

`LiveAudit.watch()` scannt, zeigt den Layer und hält ihn auf Stand, solange sich
die Seite ändert; `unwatch()` beendet das, `hide()` ebenfalls — ein Layer, den
niemand sieht, muss nicht mitrechnen. In der Seitenleiste steht dafür ein
Kontrollkästchen: kein stiller Automatismus, denn Mitlaufen kostet bei jeder
Änderung einen Scan, und wer prüft, soll wissen, dass unter ihm etwas rechnet.
Der Schalter meldet sich über `configureLive()` an — die Oberfläche kennt
`watch()` nicht, weil sie unter `browser` hängt und nicht über dem
Einstiegspaket.

- **Der Schalter zeigt, was gewollt ist**, auch während der erste Scan noch läuft.
- **Der jüngste Aufruf gewinnt.** `show()` und `watch()` scannen asynchron; ein `hide()` oder ein
  neuerer Aufruf dazwischen verhindert, dass der ältere noch zeichnet.
- **`show()` beendet den Live-Modus nicht**, sondern gibt ihm die neue Wurzel und die neuen Optionen.
- **Ein Nachscan nimmt niemandem den Platz weg.** Offenes Popover, Fokus und Scrollposition bleiben,
  solange es denselben Befund am selben Element noch gibt; sonst schließt das Popover, und der Fokus
  geht an die Leiste.
- **Tab-Reihenfolge und Scan-Nachweis zählen je Dokument**, nicht je Eintrag in `documents`
  (`packages/ui/src/taborder.ts`, `scanEvidence()`).

Der Aufbau folgt der Messung aus dem Spike: Der Collector ist der Engpass
(79 ms bei 31.000 Knoten, rund 90 % der Gesamtzeit). Ein Vollscan je Mutation
wäre auf einer Seite, die sich bewegt, sofort spürbar. Deshalb:

- **Entprellt**, Vorgabe 200 ms nach der letzten Mutation — aber **höchstens
  1 s** ab der ersten offenen Änderung (`maxWaitMs`). Ohne diese Grenze hungert
  der Modus aus: Auf barrierlab.eu tickte ein Countdown alle 100 ms, und der
  Layer zog während 20 s Simulation kein einziges Mal nach (Issue #5).
- **Zustände ohne Mutation.** `:checked`, `:has()` und Custom Properties ändern
  nichts am DOM. Der Modus hört auf `change` — neu gescannt wird dann die ganze
  beobachtete Wurzel, weil ein Selektor überall wirken kann — und auf
  `transitionend`, dann nur das Element, das sich bewegt hat; so wird ein Scan,
  der mitten in einen Übergang fiel, nach dessen Ende nachgeholt. Alles Übrige
  stößt der Host über `LiveAudit.rescan(root?)` an; ohne Live-Modus wiederholt
  es den letzten `show()`.
- **Neu gescannt wird nur der geänderte Teilbaum.** Aus den Mutationszielen
  wird die kleinste Menge Wurzeln bestimmt, die sie abdeckt — wird ein ganzer
  Bereich ausgetauscht, bleibt eine Wurzel übrig statt hundert.
- **Ein neu gescannter Teilbaum ist ein eigener Geltungsbereich** in
  `documents`, genau wie ein Same-Origin-Frame und aus demselben Grund: eigener
  Scan, eigener ID-Raum. Indizes aus zwei Arenen lassen sich nicht mischen.
- Beim Einfügen fallen Befunde, ungeprüfte Bereiche und ganze Geltungsbereiche
  weg, die im geänderten Teil lagen oder nicht mehr im Dokument hängen. Die
  Element-Zuordnung wird dabei mitgeräumt, sonst hielte sie abgehängte Knoten
  fest und der Speicher wüchse mit jeder Änderung.

**Bekannter Fehler in `@casoon/a11y-browser` (barrierlab), Stand 0.2.0:** Befunde an der Wurzel eines
nachgescannten Teilbaums gelten dort als dokumentweit und fallen weg. Ändert sich ein Attribut an einem
`<img>` ohne `alt`, verschwindet dessen Befund bis zum nächsten Vollscan.

**Zwei Grenzen, beide ausdrücklich:**

- **Dokumentweite Regeln bleiben auf dem Stand des letzten Vollscans.** Fehlende
  `main`-Landmark, fehlender Titel, fehlende `h1`: Sie melden am Wurzelknoten
  der Arena und sind auf einem Fragment nicht sinnvoll zu prüfen — daran ist der
  Selbsttest des Layers schon aufgelaufen. Ihre Befunde bleiben deshalb stehen,
  statt zu verschwinden oder falsch neu zu entstehen. Sie sind damit so alt wie
  der letzte Vollscan; das ist lieber alt als erfunden.
- **Mutationen *innerhalb* eines Same-Origin-Frames werden nicht beobachtet.**
  Ein `MutationObserver` im Hauptdokument sieht sie nicht, und ein eigener
  Beobachter je Frame brächte Teilbäume hervor, die nicht im Hauptdokument
  hängen — deren Marker müssten den Frame-Versatz mitführen. Frames werden
  mitgescannt, sobald sich ein Teilbaum über ihnen ändert.

Shadow Roots werden mitbeobachtet: Ein Beobachter am Host sieht nicht hinein,
deshalb bekommt jeder offene Shadow Root aus dem Ergebnis einen eigenen, und
nach jedem Durchgang die neu hinzugekommenen.

Der eigene Layer ist von der Beobachtung ausgenommen. Ohne das liefe der Modus
im Kreis: `show()` hängt den Host an `<body>` und setzt Inline-Stile an ihm,
beides Mutationen, und jede löste den nächsten Scan aus.

## Konformitäts-Korpus (02.12.2026)

`tests/browser/konformitaet.spec.ts` lässt das gemeinsame Korpus aus barrierlab
(`corpus/`, 231 Fälle, 2.488 Erwartungen, Regelkennungen aus `a11y-rules`; barrierlab#293)
gegen den Layer in der Seite laufen — frische Seite je Fall, `rendering`, `focus`
und die Sonden `paste`/`focus`/`spacing`. Die Revision steht in
`tests/browser/korpus-revision.txt`; der Checkout `../barrierlab` muss darauf
stehen, sonst scheitert ein eigener Test. `LIVEAUDIT_CORPUS` überschreibt den Ort
(ohne Revisionsprüfung); fehlt das Korpus, wird übersprungen. Erwartungen mit
`requires: ["tier:stylesheets"]` überspringt der Läufer (58), weil der Collector
keine Stylesheets liefert. Bekannte Abweichungen stehen in
`konformitaet-baseline.json`, der Test scheitert nur an **neuen**; Aktualisieren
mit `UPDATE_BASELINE=1`.

Stand: **110 Abweichungen** (vorher 253 gegen das auditmysite-Korpus; dessen
auditmysite-eigene Kennungen stehen nicht mehr darin). Der Läufer wartet 400 ms
(Fixtures verändern ihr DOM per `setTimeout`), scannt 1280, 390 Pixel und dunkel
(je Erwartung gilt das Maximum) und prüft Frame-Inhalte als
`iframe#x [frame] input#y` gegen das Frame-Dokument.

Rest: 67 *nicht gelaufen* (Tier oder Sonde nicht angefordert: Bewegung,
Orientierung, Textabstand, Medien, `capability_missing` ohne Eingabe), 39 *fehlt*
(verstreut: `contrast/text-undetermined`, Cross-Origin-Frames, `targets/size`),
1 *Verstoß statt pass*, 3 *Befund review*.

Einzelprüfung der verbleibenden Abweichungen (Chromium):

- **Kein Eingabekanal im WASM, behoben im Bericht (`@casoon/a11y-wasm` 0.17.5):**
  `color/link-indistinct` und `contrast/control-*` stehen ohne Messung als
  *nicht gelaufen* (`capability_missing`), nicht mehr als gelaufen mit null
  Befunden (barrierlab#291). Der Collector liefert ihnen weiter nichts.
- **Collector-Fehler, behoben:** `-webkit-text-fill-color` wird gelesen; Text
  über einer absolut positionierten Fläche, die nicht sein Vorfahre ist
  (Overlay, Bild daneben), ist `UNTESTED` statt gegen die Seite gemessen
  (`opacity: 0` zählt nicht). Der Dunkelmodus war ein Läufer-Mangel — der
  Läufer scannt jetzt auch mit `prefers-color-scheme: dark`.
- **Behoben:** visuell versteckter Text (`.sr-only`) bekommt keinen
  Kontrastbefund: Der Collector setzt das Flag-Bit „optisch verborgen“
  (`@casoon/a11y-wasm` 0.17.5, barrierlab#292).
- **Verdikt eine Stufe darunter, in der Seite nicht besser entscheidbar:**
  `context/on-input` (Handler als `REVIEW` statt `FAIL`), `tables/header-missing`
  (fett gesetzte Kopfzeile), `contrast/text-undetermined` und
  `language/part-undetermined` (bei uns `UNTESTED` statt `REVIEW`).
- **Bewusst anders:** `frames/cross-origin` steht als nicht erreichter Bereich
  in der Seitenleiste, nicht als Befund; `audit_exclude_*` prüft eine
  auditmysite-Konfiguration, die es hier nicht gibt.
- **Untersucht, kein Collector-Fehler:**
  - `names/required-missing` (6 statt 4): der installierte Regelkern meldet
    `meter` und `progressbar` hier statt unter `names/indicator-name-missing`,
    die es in dieser Version nicht gibt (Regel unbekannt) — Regelstand, nicht
    Adapter.
  - `display/init-missing`: die Regel prüft den *ursprünglichen* HTML-Zustand
    vor den Skripten; in der Seite ist er nicht mehr zu sehen, `REVIEW` bzw.
    kein Befund ist die ehrliche Aussage.
  - `targets/size` ohne Selektor (9 Fixtures): der Collector liefert für die
    Bedienelemente Maße und `targets/size-enhanced` trifft (z. B.
    `aria_and_widgets`); dass `targets/size` selbst schweigt, entscheidet der
    Regelkern (Abstandsausnahme) — gehört, falls falsch, nach barrierlab.
- **Offen:** `target_size_animation` (Befund hängt vom Zeitpunkt der Messung ab).

## Browser-Regressionstests

**Der Inspector-Layer ist in jsdom nicht prüfbar** — Geometrie,
`pointer-events`, `elementFromPoint()` und Fokusverhalten bildet es nicht ab.
Bis zum 20.09.2026 war er deshalb von Hand über eine Schaltfläche in
`examples/inspector.html` gemessen. Das ist keine Regressionsprüfung: Es fällt
nur auf, wenn jemand hinsieht.

`pnpm test:browser` fährt die Fälle in `tests/browser/` gegen Chromium, darunter:

| Datei | Prüft |
|---|---|
| `zusicherungen.spec.ts` | genau ein Host als letztes Kind von `<body>`, `fixed` und `pointer-events: none`, unveränderter Teilbaum (Markup, Rechtecke, Scrollhöhe), restloses `hide()`, ein echter Klick neben dem Layer, Fokusrückgabe |
| `bedienung.spec.ts` | Marker, Popover, Escape, Seitenleiste, Andocken und Ziehgriff — jeweils mit Maus **und** Tastatur |
| `geometrie.spec.ts` | Marker über Same-Origin-Rahmen (samt `clientLeft`) und offenem Shadow Root, Mitwandern beim Scrollen, Neusetzen bei geänderter Fenstergröße |
| `kontrast.spec.ts` | Hintergrund an Shadow-Grenzen und am Slot, Farben in `oklch()` und `lab()`, dazu die fünf bekannten Fälle aus `examples/contrast.html` als Regressionsschutz |
| `live.spec.ts` | Der Layer läuft mit: Element dazu, Element weg, Befund behoben, Nachbarbefund unberührt, `unwatch()` beendet es; eine nie ruhende Seite hungert ihn nicht aus; `change` und `rescan()` erfassen reine CSS-Zustände |
| `live-ablauf.spec.ts` | Popover, Fokus, Scrollposition, Tab-Nummern und Nachweis über einen Nachscan hinweg; Schalterstand; `hide()`, `unwatch()` und `show()` während eines laufenden Scans |
| `testmodus.spec.ts` | Die vier Tests wirken, lassen sich zurücknehmen und fassen den Teilbaum nicht an; fehlendes `testmode.js` wird gemeldet; die Demo der Projektseite bringt es mit |
| `regeln-ohne-lauf.spec.ts` | Die Gruppe der Regeln ohne Lauf nennt die Tier-3-Kennungen samt Grund, und verschwindet, sobald der Durchgang lief |
| `nachweis.spec.ts` | Ein Dokument ohne Befund zeigt Knoten, gelaufene Regeln und Zeitpunkt; ausgefilterte Befunde behalten den Filterhinweis |
| `gewicht.spec.ts` | Je eine Datei pro Art wird gezählt, LiveAudits eigene Dateien nicht; Chromium liefert LCP; der aufgeklappte Abschnitt bleibt beim Neuzeichnen offen; andere Herkünfte nach Anbieter, Aufhaltendes im `<head>`; fehlt `weight.js` oder sein WASM-Modul, steht das da |

Die Fälle laufen gegen `examples/inspector.html` und eine eigene Fixture unter
`tests/browser/fixtures/`. Der Cross-Origin-Rahmen des Beispiels wird
abgewiesen — er soll einen UNTESTED-Bereich erzeugen, und dafür genügt ein
Rahmen, in den niemand hineinsieht; die Tests brauchen kein Netz.

**Gegengeprüft, nicht nur grün.** Zwei Mutationen belegen, dass die Fälle
greifen: `pointer-events: auto` am Host lässt die Host-Zusicherung und den Klick
neben dem Layer fallen, eine entfernte Fokusrückgabe genau den Fokusfall — und
sonst nichts.

**Chromium läuft vollständig durch** (zuletzt 01.12.2026). **WebKit** überspringt die
zwei Medientests (WebKit startet ungemuteten Ton nicht von selbst) und markiert einen
Sondentest als `fixme`: Nach der Textabstand-Messung scrollt WebKit ein fokussiertes
Textfeld asynchron wieder ins Bild (Scrollposition 0 statt 800); eine Rücknahme im
Scan genügt dort nicht. Betrifft nur die Sonde `spacing` mit fokussiertem Feld.
**Firefox startet auf dieser Maschine nicht**: „Could not find profile folder",
auch nach `playwright install --force firefox` und außerhalb der Sandbox. Das
ist ein Einrichtungsproblem, kein Befund am Layer — die Projekte sind
konfiguriert, `pnpm exec playwright test --project=firefox` läuft, sobald
Firefox startet.

## Die Projektseite

`site/` ist die GitHub-Pages-Seite (`casoon.github.io/liveaudit`) auf dem
gemeinsamen Theme `@casoon/pages-theme`. Das Theme liegt als Kopie unter
`site/vendor/pages-theme/` und wird **in `gh-pages-template` geändert, nie
hier** — `SOURCE` nennt den Stand.

Zwei Abweichungen von den übrigen Projektseiten, beide aus dem Gegenstand:

- **Die veröffentlichte Doku liegt in `site/docs/`, nicht in `docs/`.** `docs/`
  ist hier die interne Lebend-Doku und nicht für Besucher geschrieben. Die
  Sammlung zeigt deshalb über `docsCollection({ base: './docs' })` woanders hin.
- **Statt eines Showcase gibt es `/demo/`.** Ein Werkzeug, das Befunde auf die
  laufende Seite legt, ist als Standbild nicht das, was es ist. Die Demo-Seite
  lädt `dist/inspector.js`, ruft `enable()` und scannt die Seite, auf der sie
  steht — samt Theme. Dafür hat das Theme mit 0.2.0 einen Demo-Bereich bekommen:
  Die Bühne trägt `data-demo`, und nur dort dürfen eigene Skripte liegen und
  nimmt `check-site.cjs` axe zurück. Ohne diese Ausnahme meldete die Prüfung
  genau die Fehler, die die Demo vorzeigt.

`site/` hängt im pnpm-Workspace, damit es bei einem Lockfile bleibt. Gebaut wird
in zwei Schritten: `pnpm build` an der Wurzel erzeugt `dist/`,
`pnpm --filter liveaudit-site build` kopiert das Ergebnis über
`scripts/site-demo.js` nach `site/public/demo/` und baut die Seite.
`.github/workflows/pages.yml` macht beides; seit die WASM-Schicht als Paket
kommt, braucht er keine Rust-Werkzeuge mehr. Die Pages-Quelle ist „GitHub
Actions"; der Workflow läuft bei jedem Push auf `main` und veröffentlicht
`site/dist`. Die kopierten Artefakte sind
ignoriert; committet ist nur `site/public/demo/start.js`.

Biome kennt `.astro` nur bis zum Frontmatter: Es liest den TypeScript-Kopf,
sieht die Vorlage darunter aber nicht und hält jeden Import für ungenutzt. Die
beiden Regeln sind für `**/*.astro` deshalb abgeschaltet — geprüft werden diese
Dateien von `astro check`, nicht von Biome.

Gemessen am 20.09.2026: `check-site.cjs` meldet über neun Seiten in hell und
dunkel **all clean** — kein axe-Befund, keine fremde Herkunft, keine toten
Links. Die Demo selbst findet **18 Befunde über 190 Knoten**, mit
Kontrastdurchgang **27** (nachgemessen am 28.09.2026 mit `a11y-rules` 0.12.0;
das Duplikat-Beispiel trägt seitdem einen `aria-describedby`-Verweis, weil eine
doppelte ID ohne Verweis nach WCAG 2.2 kein Befund mehr ist); darunter `contrast/text-insufficient` bei 2,85:1 und
`contrast/text-undetermined` auf dem Verlauf, also ein sichtbares `UNTESTED`.

Ein Befund aus dem Bau:

- **Das Theme selbst erzeugt `contrast/text-undetermined`.** Kopfleiste und
  einige Textflächen arbeiten mit halbdurchsichtigem Hintergrund; dort lässt sich
  die Fläche hinter dem Text nicht auf eine Farbe zurückführen. Die Antwort ist
  richtig — und auf einer Demo-Seite sogar lehrreich —, aber es ist ein echter
  Befund für `gh-pages-template`.

## Nächste Schritte

Die fünf Schritte aus [build-plan.md](build-plan.md) sind abgeschlossen, dazu
Tier 3 mit Kontrast und der Live-Modus. Offen bleiben aus dem Abschnitt „Danach"
die Tier-4-Prüfungen — Fokusreihenfolge, Zielgrößen, Reflow, Medien-Prüfliste —
und der Konformitäts-Korpus über alle drei Repositories. Offen aus diesem
Durchgang:

- **Bereichsbewusste ID-Auflösung** über Shadow-Grenzen — ein Befund für
  `a11y-dom`/`accname` in barrierlab, keine Regel für dieses Repository. Siehe
  [constraints.md](constraints.md).
- **Nur Chromium gemessen.** Firefox und Safari haben andere DOM-Zugriffskosten.
- **`prefers-reduced-motion` ist umgesetzt, aber nicht per Emulation geprüft.**
  Der Pfad ist eine Media Query im Stylesheet und `matchMedia` vor
  `scrollIntoView`.

## Weiterführende Dokumente

- [architecture.md](architecture.md) — Pipeline, Datenmodell, Analysephasen, Visualisierung
- [decisions.md](decisions.md) — Namensentscheidung, Architekturentscheidungen
- [constraints.md](constraints.md) — was WASM/das Tool grundsätzlich nicht leisten kann
- [build-plan.md](build-plan.md) — was als Nächstes zu bauen ist, in Reihenfolge
- [../spike/ERGEBNIS.md](../spike/ERGEBNIS.md) — die Performance-Messung
