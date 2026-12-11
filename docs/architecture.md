# Architecture — LiveAudit

Die Architektur, wie sie gebaut ist. Der Stand im Einzelnen steht in
[project-state.md](project-state.md).

## Pipeline

Drei-Schichten-Architektur. WASM ist die portable Analyse-Engine, TypeScript ist
die Schicht, die den Browser versteht — WASM selbst hat keinen Browser-Zugriff
(siehe [constraints.md](constraints.md)).

```mermaid
flowchart TB
  Site["Beliebige Webseite\n(WordPress · Astro · React · Vue · PHP · HTML)"]
  Entry["packages/liveaudit (TypeScript)\nFreischaltung · öffentliche API"]
  Adapter["@casoon/a11y-browser (TypeScript)\nDOM · Shadow DOM · Frames\nTier-3-Stile · MutationObserver"]
  Core["@casoon/a11y-wasm (Rust → WASM, externes Paket)\na11y-dom · a11y-rules · accname · a11y-report"]
  UI["packages/ui (TypeScript + CSS)\nInspector-Layer · Rahmen · Marker · Seitenleiste"]

  Site -->|"<script src=inspector.js>"| Entry
  Entry -->|"scan()"| Adapter
  Adapter -->|"Arena im WASM-Speicher"| Core
  Core -->|"Finding[]"| Entry
  Entry -->|"show()"| UI
```

Der Rust-Core ist bewusst von der Browser-Welt entkoppelt: Dieselben Crates
laufen in `astro-post-audit` zur Build-Zeit und in `auditmysite` über CDP. Ein
eigenes CLI gehört deshalb nicht in dieses Repository.

## Paketstruktur

```
liveaudit/
packages/
├── browser/    TypeScript: Collector, Scan, Element-Identität, Seitengewicht
├── ui/         TypeScript + CSS: Inspector-Layer
└── liveaudit/  TypeScript: Freischaltung und öffentliche API
```

Die Abhängigkeiten laufen in eine Richtung: `liveaudit → ui → browser`, und am
Ende steht `@casoon/a11y-wasm` — `browser` braucht es für den Scan, `liveaudit`
initialisiert das Modul. Läge die öffentliche API in `browser`, entstünde ein
Zyklus — sie braucht `show()`/`hide()` aus `ui`, während `ui` auf `browser`
aufbaut.

Build-Output: `dist/inspector.js`, `dist/a11y_wasm_bg.wasm`. Der Anwender bindet
nur `inspector.js` ein, das WASM lädt sich selbst nach.

Die WASM-Schicht liegt **nicht mehr in diesem Repository**. Sie ist als
[`@casoon/a11y-wasm`](https://www.npmjs.com/package/@casoon/a11y-wasm)
herausgezogen und wohnt im Monorepo
[barrierlab](https://github.com/casoon/barrierlab), zusammen mit den Crates, die
sie einbindet. Dieses Repository baut kein Rust mehr; es nimmt das fertige
Artefakt als Abhängigkeit. Das Paket enthält **keinen eigenen Regelbestand**,
sondern nur den Arena-Adapter und die wasm-bindgen-Grenze über:

| Crate | Rolle | crates.io |
|---|---|---|
| `a11y-dom` | Baum-Traits und Fähigkeits-Tiers | [a11y-dom](https://crates.io/crates/a11y-dom) |
| `a11y-rules` | die Regeln selbst | [a11y-rules](https://crates.io/crates/a11y-rules) |
| `accname` | Accessible Name und Rolle | [accname](https://crates.io/crates/accname) |
| `a11y-report` | Finding- und Berichtsmodell | [a11y-report](https://crates.io/crates/a11y-report) |

Derselbe Bestand bedient astro-post-audit (Build-Zeit) und auditmysite
(CI/Crawl). Identische Rule-IDs über alle drei Oberflächen sind der Grund für den
Rust-Kern — siehe [decisions.md](decisions.md).

## Datenmodell: die Arena

Der Browser Adapter erzeugt keinen rohen DOM-Dump, sondern materialisiert den
Baum einmal als Arena im WASM-Linearspeicher. Darüber implementiert der Rust-Kern
`a11y_dom::Node` und `a11y_dom::Document`.

**Warum eine Arena und kein Callback-Modell:** WASM kann nicht pro Trait-Methode
nach JavaScript zurückrufen — jedes `children()` wäre ein FFI-Übergang. Der Baum
wird deshalb in einem Durchlauf übertragen und danach rein in Rust traversiert.

Die Übertragung läuft spaltenweise, nicht als Objektliste:

```
tag:          Uint32Array   internierte Tagnamen
parent:       Int32Array    Elternindex, -1 für die Wurzel
text_off/len: Uint32Array   Bereich im Blob
attr_start:   Uint32Array   Bereich in den Attributspalten (+1 Sentinel)
attr_name:    Uint32Array   internierte Attributnamen
attr_val_*:   Uint32Array   Bereich im Blob
blob:         Uint8Array    ein UTF-8-Puffer für alle Texte und Attributwerte
```

Gemessen (siehe [../spike/ERGEBNIS.md](../spike/ERGEBNIS.md)): Der Aufbau kostet
0,5 ms bei 31.000 Knoten und 3,8 ms bei 723.000. **Der Engpass ist nicht die
WASM-Grenze, sondern die DOM-Traversierung in JavaScript davor** — 79 ms bei
31.000 Knoten, rund 90 % der Gesamtzeit. Optimierungsarbeit gehört deshalb in den
Collector, nicht in die Serialisierung.

## Fähigkeits-Tiers

Die drei Oberflächen unterscheiden sich nicht darin, wie sie dieselben Daten
darstellen, sondern darin, **welche Daten es überhaupt gibt**:

| | statisches HTML | Chrome via CDP | LiveAudit (In-Page) |
|---|---|---|---|
| Struktur — Tags, Attribute, Text | ✓ | ✓ | ✓ |
| Semantik — Rolle, Accessible Name | berechnet | nativ | **berechnet** |
| Rendering — Stile, Geometrie | — | ✓ | ✓ |
| Interaktion — Fokus, Ereignisse | — | ✓ | ✓ (nativ, billig) |

Eine Regel, deren Tier der Host nicht bedient, läuft nicht und wird mit Grund
als nicht gelaufen vermerkt (`capability_missing`) — nicht als `PASS` und nicht
durch Schweigen. `UNTESTED` ist etwas anderes: der Zustand eines Befunds, wenn
eine Regel lief, aber automatisch nicht entscheiden konnte.

**Wichtig für LiveAudit:** In-Page-JavaScript kommt **nicht** an den nativen
Accessibility-Tree. `getComputedRole`/`getComputedLabel` sind
WebDriver-Protokollbefehle, keine In-Page-APIs. Rolle und Accessible Name
berechnet deshalb das `accname`-Crate über der Arena.

## Analysephasen

Ein Vollscan mit `getComputedStyle()` je Knoten ist auf großen Seiten zu teuer.
Die Analyse läuft deshalb gestaffelt, und jede Stufe hat ihren eigenen Ort:

1. **Struktur** — `collect.ts` in `@casoon/a11y-browser` läuft einmal über den
   gesamten Baum und füllt die Arena: Tags, Attribute, Text, Hierarchie. Das ist
   der gemessene Engpass, nicht die WASM-Grenze.
2. **Semantik** — Rolle und Accessible Name berechnet `accname` **in Rust über
   der Arena**, nicht JavaScript über dem DOM. Der `accname::IdIndex` entsteht
   einmal je Scan; je Knoten gebaut würde die Namensauflösung quadratisch.
3. **Rendering** — `rendering.ts` in `@casoon/a11y-browser`, nur auf Anforderung über
   `scan(root, { rendering: true })`. Erfasst Farbe, Schriftgröße und -gewicht
   sowie den effektiven Hintergrund, letzteren über eine Merkliste je
   Vorfahrenkette: ohne sie läuft die Traversierung über dieselben Vorfahren
   immer wieder. Geometrie (`bounds`) gehört hierher, ist aber nicht erhoben —
   sie kommt mit der ersten Regel, die sie braucht.

## Rule Engine

Die Regeln kommen aus `a11y-rules` und sind freie generische Funktionen, pro Tier
registriert. `@casoon/a11y-wasm` wählt die Einstiegsfunktion nach dem, was der
Collector liefert:

```rust
// Struktur und Semantik — der Normalfall
let report = a11y_rules::run_with_semantics(&SemanticArena::new(&arena));

// Zusätzlich Tier 3, wenn der Rendering-Durchgang lief
let report = a11y_rules::run_full(&RenderArena::new(&arena, spalten));
```

Ein Finding trägt `rule_id` (etwa `images/alt-missing`), `outcome`, `severity`,
`message`, WCAG-Bezug und `location.node` — den Arena-Index als Text. Der
vollständige Vertrag steht als TypeScript-Typ in
`report.ts` in `@casoon/a11y-browser` und ist über alle drei Oberflächen derselbe;
die Feldnamen sind die des Rust-Modells und werden nicht umbenannt.

Die Texte eines Findings sind englisch. `a11y-rules` kann sie auch auf Deutsch
liefern (`run_with_semantics_in(doc, Locale::De)`), aber nur mit dem Feature
`de`; `@casoon/a11y-wasm` baut ohne es und ruft die englischen Einstiege auf.
Die deutschen Vorlagen kommen so gar nicht erst in das ausgelieferte Modul.

Daneben liefert der Bericht je Regel einen `RuleRun`: `not_run` sagt, **warum**
eine Regel nicht lief — `capability_missing`, wenn der Host das Tier nicht
bedient.

`outcome` und `severity` sind getrennte Dimensionen: *wie sicher* ist die Aussage
gegenüber *wie schwer* wiegt das Problem. Eine dritte Achse `certainty` gibt es
bewusst nicht — eine nur heuristisch belegbare Regel liefert `outcome: review`
statt `fail` mit niedriger Gewissheit (siehe [decisions.md](decisions.md)).

## Element-Identität ohne DOM-Mutation

Der Scan schreibt keine Attribute in den untersuchten DOM (kein
`data-liveaudit-id="193"`), weil das die geprüfte Seite verändern würde.
Stattdessen hält der Adapter die Zuordnung im Speicher:

```typescript
const elementToId = new WeakMap<Element, number>();
const idToElement = new Map<number, Element>();
```

WASM liefert `nodeId`s in seinen Findings zurück, TypeScript löst sie über
`idToElement.get(nodeId)` auf das reale Element auf.

## Visualisierung

Die Visualisierung läuft als **Inspector-Layer** über der Seite, nicht als
Manipulation des geprüften Teilbaums. Bewusst nicht „Overlay" genannt: der Begriff
bezeichnet eine Kategorie von Werkzeugen, die die Seite zu *reparieren* vorgeben.
LiveAudit prüft und repariert nicht (siehe
[decisions.md](decisions.md)).

Das gesamte UI liegt in einem Shadow-DOM-Host:

```html
<liveaudit-inspector>
    #shadow-root
        ...
</liveaudit-inspector>
```

Der Shadow DOM isoliert das Tool von Seiten-CSS (WordPress-Theme, Bootstrap,
Tailwind, `!important`, wilde `z-index`-Regeln). Positionierung von Markierungen
läuft über `getBoundingClientRect()` + `position: fixed`, nie über
`element.style.border = ...` am Zielelement (das würde das Layout verändern).
Der Host ist `pointer-events: none`; nur Marker und Panel setzen
`pointer-events: auto`.

Vier Darstellungsvarianten:

1. **Rahmen** — für Elemente ab 34 × 18 px: Rechteck im Layer, deckungsgleich
   mit `getBoundingClientRect()` des Zielelements, `pointer-events: none`.
2. **Marker plus Popover** — für **jeden** Befund, auch dort, wo ein Rahmen
   daneben steht: Der nummerierte Marker ist das Bedienelement. Klick öffnet ein
   Popover mit Erklärung, WCAG-Referenz, Code-Ausschnitt und den Aktionen
   „Reveal element" und „Details in the list".
3. **Seitenleiste** — Befundliste, gruppiert nach dem Präfix der Rule-ID
   (`images`, `forms`, `aria`, `keyboard`, `contrast`, …), andockbar an alle vier
   Kanten. Klick auf einen Befund scrollt per `scrollIntoView` zum Element —
   weich, außer bei `prefers-reduced-motion` — und zeigt dessen Marker. Das
   verbindet Report und reale Seite.
4. **Fokusreihenfolge** — nummerierte Marker über der tatsächlichen
   Tab-Reihenfolge, inkl. Auflistung der `tabindex`-Werte, um Fälle wie
   `tabindex="4"` neben `tabindex="12"` oder unsichtbare fokussierbare Elemente
   sichtbar zu machen. **Braucht Tier 4 und ist nicht gebaut.**

## Nachweis und Seitengewicht

Unter den Zählern der Seitenleiste steht, was der Scan getan hat — Knoten,
gelaufene und nicht gelaufene Regeln, Zeitpunkt —, damit „geprüft, nichts
gefunden" von „nicht gelaufen" zu unterscheiden ist.

Am Ende der Leiste steht aufklappbar das Seitengewicht. Es kommt nicht aus
`a11y-rules`, sondern aus den Messwerten des Browsers:
`weight.ts` in `@casoon/a11y-browser` liest Resource und Navigation Timing sowie
die gepufferten LCP- und Layout-Shift-Einträge. Gemessen wird in `show()` des
Layers, also bei jedem neuen Ergebnis. Das Einstiegspaket meldet die eigenen
Dateien (`import.meta.url` und das WASM-Modul daneben) an, damit sie nicht
mitzählen.

## Live-Modus

Moderne Seiten (React/Vue/Astro Islands) verändern ihren DOM laufend. Ein
`MutationObserver` beobachtet das und löst nach einem Debounce von 200 ms einen
Re-Scan des geänderten Teilbaums aus, nie des ganzen Dokuments.

## Umfang

Gebaut ist die Kette DOM Collector → Arena → Rule Engine → `Finding[]` →
Inspector-Layer, dazu der Tier-3-Durchgang für Kontrast und der Live-Modus. Der
Regelkatalog steht in `a11y-rules` und wächst dort, nicht hier. Was noch fehlt —
Tier 4, Grenzwerte für das Seitengewicht, Konformitäts-Korpus — steht mit Abnahmekriterien in
[build-plan.md](build-plan.md).
