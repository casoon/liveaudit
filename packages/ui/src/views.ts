/**
 * Die beiden gebauten Ansichten: Seitenleiste und Popover.
 *
 * Eigenes DOM, keine Framework-Laufzeit — eine solche im Bundle wäre gegen das
 * Bundle-Budget (siehe `CLAUDE.md`, Stack).
 *
 * Der Layer ist selbst ein Barrierefreiheits-Werkzeug. Deshalb gilt hier, was er
 * an anderen prüft: jede Schaltfläche trägt einen Namen, sichtbarer Text steckt
 * im zugänglichen Namen, Gruppen sind über Überschriften benannt, und die Farbe
 * eines Badges wiederholt nur, was als Text darin steht.
 */

import type { Outcome } from "@casoon/a11y-browser/report";
import {
  type PageWeight,
  WEIGHT_CATEGORIES,
  type WeightBucket,
  type WeightCategory,
} from "@casoon/a11y-browser/weight";
import { DOCK_SIDES, type DockSide, dockLabel } from "./dock.ts";
import {
  categoryLabel,
  type Item,
  type NotRunEntry,
  notRunLabel,
  OUTCOME_ORDER,
  outcomeGloss,
  type ScanEvidence,
  severityLabel,
  type UntestedScopeEntry,
} from "./model.ts";

type Attrs = Record<string, string | number | boolean | undefined>;

/** Ein Element bauen. Ersetzt den Teil eines Frameworks, den der Layer braucht. */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Attrs = {},
  children: Array<Node | string> = [],
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attrs)) {
    if (value === undefined || value === false) continue;
    node.setAttribute(name, value === true ? "" : String(value));
  }
  node.append(...children);
  return node;
}

/** Zustand und Schweregrad als zwei getrennte Badges. Nie eine gemeinsame Zahl. */
function badges(item: Item): HTMLElement[] {
  return [
    el("span", { class: `badge o-${item.finding.outcome}` }, [item.finding.outcome.toUpperCase()]),
    el("span", { class: "badge-sev" }, [`Severity ${severityLabel(item.finding.severity)}`]),
  ];
}

export interface PanelState {
  items: readonly Item[];
  visible: readonly Item[];
  groups: Map<string, Item[]>;
  counts: Record<Outcome, number>;
  outcomes: ReadonlySet<Outcome>;
  /** Textfilter über Rule-ID und Meldung; leer = kein Filter. */
  query: string;
  /** Zugeklappte Gruppen — nur im Speicher, wechselt mit dem Scan, nicht mit dem Prüfenden. */
  closed: ReadonlySet<string>;
  selected: string | null;
  notRun: readonly NotRunEntry[];
  scopes: readonly UntestedScopeEntry[];
  /** Befunde ohne Marker — Dokumentbezug oder nicht dargestelltes Element. */
  unplaced: ReadonlySet<string>;
  dock: DockSide;
  /** Der Live-Modus, sofern das Einstiegspaket ihn angemeldet hat. */
  live: { verfuegbar: boolean; aktiv: boolean };
  evidence: ScanEvidence;
  /** `null`, solange nicht gemessen wurde. */
  weight: PageWeight | null;
  weightOpen: boolean;
  /** Nummern der Tabreihenfolge auf der Seite. */
  tabOrder: boolean;
  /** Eingeschaltete Tests des Test-Modus. */
  tests: ReadonlySet<string>;
  /** `testmode.js` ließ sich nicht laden. */
  testsFehlen: boolean;
}

/**
 * Der Nachweis, dass gescannt wurde. Die Zählung steht in einer
 * Statusmeldung; die Uhrzeit liegt bewusst außerhalb, sonst sagte ein
 * Screenreader im Live-Modus bei jedem Nachscan die Uhrzeit an.
 */
function evidenceLine(evidence: ScanEvidence): HTMLElement {
  const zahl = (n: number): string => n.toLocaleString("en-US");
  const teile = [
    `${zahl(evidence.nodes)} nodes scanned`,
    ...(evidence.documents > 1 ? [`in ${evidence.documents} documents`] : []),
    `${evidence.rulesRan} rules ran`,
    ...(evidence.rulesNotRun > 0 ? [`${evidence.rulesNotRun} did not run`] : []),
  ];
  const zeit = evidence.scannedAt.toLocaleTimeString("en-GB", { hour12: false });
  return el("p", { class: "evidence" }, [
    el("span", { role: "status" }, [teile.join(" · ")]),
    " · ",
    el("span", {}, [`last scan ${zeit}`]),
  ]);
}

export interface PanelCallbacks {
  onSelect(key: string): void;
  onToggleOutcome(outcome: Outcome, shown: boolean): void;
  onQuery(query: string): void;
  onToggleGroup(id: string, open: boolean): void;
  onClose(): void;
  onDock(side: DockSide): void;
  onToggleLive(an: boolean): void;
  onToggleWeight(offen: boolean): void;
  onToggleTabOrder(an: boolean): void;
  onToggleTest(id: string, an: boolean): void;
}

const WEIGHT_LABEL: Record<WeightCategory, string> = {
  html: "HTML",
  css: "CSS",
  js: "JavaScript / WASM",
  images: "Images",
  fonts: "Fonts",
  media: "Audio / video",
  other: "Other",
};

function kb(bytes: number): string {
  // Unter einem Kilobyte in Bytes: Eine 35-Byte-Datei als „0.0 KB" sähe aus wie keine.
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toLocaleString("en-US", { maximumFractionDigits: 1, minimumFractionDigits: 1 })} KB`;
}

/** Größe eines Bereichs — unbekannte Größen stehen daneben, nie als 0 darin. */
function size(bucket: WeightBucket): string {
  if (bucket.requests === 0) return "—";
  if (bucket.unknown === bucket.requests) return "unknown";
  return bucket.unknown > 0 ? `${kb(bucket.bytes)} + ${bucket.unknown} unknown` : kb(bucket.bytes);
}

function ms(wert: number | undefined): string {
  return wert === undefined ? "not measured" : `${Math.round(wert).toLocaleString("en-US")} ms`;
}

/**
 * Seitengewicht und Ladezeiten, aufklappbar am Ende der Leiste.
 *
 * Nur Zahlen, keine Grenzwerte: Ein Budget, gegen das gemessen wird, gehört
 * mit auditmysites `[budgets]` an eine gemeinsame Stelle, nicht hierher.
 */
function weightSection(weight: PageWeight, offen: boolean, cb: PanelCallbacks): HTMLElement {
  const zeile = (titel: string, anfragen: string, groesse: string, kopf = false) =>
    el("tr", {}, [
      el(kopf ? "th" : "td", kopf ? { scope: "row" } : {}, [titel]),
      el("td", {}, [anfragen]),
      el("td", {}, [groesse]),
    ]);

  const zeilen = WEIGHT_CATEGORIES.filter((k) => weight.buckets[k].requests > 0).map((k) =>
    zeile(WEIGHT_LABEL[k], String(weight.buckets[k].requests), size(weight.buckets[k])),
  );
  if (weight.inline.css > 0)
    zeilen.push(zeile("Inline CSS (part of HTML)", "—", kb(weight.inline.css)));
  if (weight.inline.js > 0)
    zeilen.push(zeile("Inline JS (part of HTML)", "—", kb(weight.inline.js)));

  const tabelle = el("table", { class: "weight-table" }, [
    el("caption", { class: "sr-only" }, ["Page weight by type"]),
    el("thead", {}, [
      el("tr", {}, [
        el("th", { scope: "col" }, ["Type"]),
        el("th", { scope: "col" }, ["Requests"]),
        el("th", { scope: "col" }, ["Size"]),
      ]),
    ]),
    el("tbody", {}, zeilen),
    el("tfoot", {}, [
      zeile("Total", String(weight.total.requests), size(weight.total), true),
      zeile("Other origins", String(weight.thirdParty.requests), size(weight.thirdParty), true),
    ]),
  ]);

  const t = weight.timings;
  const zeiten = el("dl", { class: "weight-dl" }, [
    el("dt", {}, ["Time to first byte"]),
    el("dd", {}, [ms(t.ttfb)]),
    el("dt", {}, ["DOM content loaded"]),
    el("dd", {}, [ms(t.domContentLoaded)]),
    el("dt", {}, ["Load"]),
    el("dd", {}, [ms(t.load)]),
    el("dt", {}, ["Largest contentful paint"]),
    el("dd", {}, [ms(t.lcp)]),
    el("dt", {}, ["Cumulative layout shift"]),
    el("dd", {}, [t.cls === undefined ? "not measured" : t.cls.toFixed(3)]),
  ]);

  const hinweise = [
    "Sizes are compressed, as delivered. Only what has loaded so far is counted — an image that loads on scroll appears once it is there.",
    ...(weight.total.unknown > 0
      ? [
          `${weight.total.unknown} request${weight.total.unknown === 1 ? "" : "s"} from other origins do not expose their size (no Timing-Allow-Origin) — shown as unknown, not as zero.`,
        ]
      : []),
    ...(weight.bufferFull
      ? ["The browser's resource list is full (250 entries) — some requests may be missing."]
      : []),
    ...(weight.excluded > 0 ? ["LiveAudit's own files are not counted."] : []),
    "Timings are from this visit in this browser — orientation, not a lab measurement.",
  ];

  const details = el("details", { class: "group weight" }, [
    el("summary", { id: "liveaudit-summary-weight" }, [
      el("h3", { id: "liveaudit-group-weight" }, [
        `Page weight — ${kb(weight.total.bytes)} · ${weight.total.requests} requests`,
      ]),
    ]),
    tabelle,
    zeiten,
    ...hinweise.map((text) => el("p", { class: "note" }, [text])),
  ]) as HTMLDetailsElement;
  details.open = offen;
  details.addEventListener("toggle", () => cb.onToggleWeight(details.open));
  return details;
}

/**
 * Der Schalter für den Live-Modus.
 *
 * Eine Kontrollkästchen-Zeile und kein stiller Automatismus: Mitzulaufen
 * kostet bei jeder Änderung einen Scan des geänderten Teilbaums, und wer prüft,
 * soll wissen, dass unter ihm etwas rechnet. Die Beschriftung sagt deshalb
 * auch, was dabei *nicht* neu bewertet wird.
 */
function liveSchalter(state: PanelState, cb: PanelCallbacks): HTMLElement {
  const box = el("input", { type: "checkbox", id: "liveaudit-live" });
  const kasten = box as HTMLInputElement;
  kasten.checked = state.live.aktiv;
  kasten.addEventListener("change", () => cb.onToggleLive(kasten.checked));

  return el("div", { class: "live" }, [
    box,
    el("label", { for: "liveaudit-live" }, ["Live mode"]),
    el("span", { class: "live-note" }, [
      state.live.aktiv
        ? "Running. Only the changed subtree is rescanned; statements about the document still come from the last full scan."
        : "Off. The layer shows the state of the last scan.",
    ]),
  ]);
}

/** Ein Ansichtsschalter: Knopf mit `aria-pressed` und einem erklärenden Satz. */
function ansichtsSchalter(
  id: string,
  label: string,
  note: string,
  an: boolean,
  onClick: () => void,
): HTMLElement {
  const button = el(
    "button",
    { type: "button", class: "action", id: `liveaudit-${id}`, "aria-pressed": String(an) },
    [label],
  );
  button.addEventListener("click", onClick);
  return el("div", { class: "taborder" }, [button, el("span", { class: "live-note" }, [note])]);
}

const TESTS: readonly (readonly [string, string, string])[] = [
  ["spacing", "Text spacing", "WCAG 1.4.12 values. Clipped text?"],
  ["walk", "Focus walk", "Moves focus along the Tab order. Alt+←/→, Esc."],
  ["forms", "Form errors", "Runs validation, sends nothing. Is each message linked?"],
  ["nocss", "No CSS", "Stylesheets off. Order still sound?"],
];

/** Die Nummern der Tabreihenfolge — eine Ansicht, kein Befund, und ohne den Fokus zu bewegen. */
function tabOrderSchalter(state: PanelState, cb: PanelCallbacks): HTMLElement {
  return ansichtsSchalter(
    "taborder",
    "Tab order",
    "Numbers the Tab key order, computed. Nothing is focused.",
    state.tabOrder,
    () => cb.onToggleTabOrder(!state.tabOrder),
  );
}

/** Darstellungen, die eine Person beurteilt — umkehrbar, ohne den Teilbaum zu verändern. */
function testSchalter(state: PanelState, cb: PanelCallbacks): HTMLElement[] {
  return TESTS.map(([id, label, note]) =>
    ansichtsSchalter(`test-${id}`, label, note, state.tests.has(id), () =>
      cb.onToggleTest(id, !state.tests.has(id)),
    ),
  );
}

/**
 * Eine klappbare Gruppe. `<details>` bringt Tastatur und Zustand mit; die
 * Überschrift bleibt eine echte `<h3>` im `<summary>`, damit die Gliederung der
 * Leiste erhalten bleibt. Anfangs sind alle offen — Zuklappen ist Sache des
 * Prüfenden, keine Vorsortierung des Werkzeugs.
 */
function group(
  id: string,
  title: string,
  children: Node[],
  state: PanelState,
  cb: PanelCallbacks,
): HTMLElement {
  const details = el("details", { class: "group" }, [
    el("summary", { id: `liveaudit-summary-${id}` }, [
      el("h3", { id: `liveaudit-group-${id}` }, [title]),
    ]),
    ...children,
  ]) as HTMLDetailsElement;
  details.open = !state.closed.has(id);
  details.addEventListener("toggle", () => cb.onToggleGroup(id, details.open));
  return details;
}

/**
 * Baut die Seitenleiste neu.
 *
 * Die Gruppierung folgt dem Präfix der Rule-ID (`images/alt-missing` →
 * „Bilder"). Die Rule-IDs stammen aus `a11y-rules` und sind über alle drei
 * Oberflächen dieselben; hier wird nur beschriftet, nicht umbenannt.
 */
export function renderPanel(panel: HTMLElement, state: PanelState, cb: PanelCallbacks): void {
  // Alles baut neu; ohne das spränge die Liste an den Anfang. Den Fokus stellt
  // der Aufrufer wieder her — Bedienelemente tragen dafür eine feste `id`.
  const scrollTop = panel.querySelector(".panel-body")?.scrollTop ?? 0;
  panel.replaceChildren();

  const close = el("button", { type: "button", class: "close", id: "liveaudit-close" }, ["Close"]);
  close.addEventListener("click", cb.onClose);

  // Die Andockwahl steht in der Kopfleiste und nicht in einem Menü: vier
  // Schaltflächen sind billiger zu bedienen als ein aufklappbares Etwas, und
  // die gewählte Kante ist ohne Öffnen ablesbar.
  const docks = el("div", { class: "docks", role: "group", "aria-label": "Dock" });
  for (const side of DOCK_SIDES) {
    const button = el(
      "button",
      {
        type: "button",
        class: "dock-btn",
        id: `liveaudit-dock-${side}`,
        "data-side": side,
        "aria-pressed": String(side === state.dock),
      },
      [el("i", { "aria-hidden": "true" })],
    );
    button.setAttribute("aria-label", `Dock ${dockLabel(side).toLowerCase()}`);
    button.addEventListener("click", () => cb.onDock(side));
    docks.append(button);
  }

  panel.append(
    el("div", { class: "panel-head" }, [
      el("div", { class: "head" }, [
        el("h2", { class: "title", id: "liveaudit-panel-title" }, ["LiveAudit"]),
        el("div", { class: "head-actions" }, [docks, close]),
      ]),
      el("p", { class: "claim" }, [
        "Inspector layer. ",
        el("strong", {}, ["It inspects. It does not repair."]),
      ]),
      ...(state.live.verfuegbar ? [liveSchalter(state, cb)] : []),
      tabOrderSchalter(state, cb),
      ...testSchalter(state, cb),
      ...(state.testsFehlen
        ? [
            el("p", { class: "note", role: "status" }, [
              "Test mode did not load. testmode.js has to be served next to inspector.js.",
            ]),
          ]
        : []),
      // Die vier Zähler sind die vier Filter: Zahl, Zustand, Erklärung — und
      // UNTESTED steht gleichrangig neben FAIL. Der Erklärtext bleibt sichtbar.
      el(
        "div",
        { class: "summary", role: "group", "aria-label": "Show findings by state" },
        OUTCOME_ORDER.map((outcome) => {
          const button = el(
            "button",
            {
              type: "button",
              class: `o-${outcome}`,
              id: `liveaudit-filter-${outcome}`,
              "aria-pressed": String(state.outcomes.has(outcome)),
            },
            [
              el("span", { class: "count" }, [String(state.counts[outcome])]),
              el("span", { class: "badge" }, [outcome.toUpperCase()]),
              el("span", { class: "gloss" }, [outcomeGloss(outcome)]),
            ],
          );
          button.addEventListener("click", () =>
            cb.onToggleOutcome(outcome, !state.outcomes.has(outcome)),
          );
          return button;
        }),
      ),
      evidenceLine(state.evidence),
    ]),
  );

  const body = el("div", { class: "panel-body" });
  panel.append(body);

  const query = el("input", {
    type: "search",
    id: "liveaudit-query",
    class: "query",
    placeholder: "Filter findings",
    "aria-label": "Filter findings",
    autocomplete: "off",
  }) as HTMLInputElement;
  query.value = state.query;
  let timer: ReturnType<typeof setTimeout> | undefined;
  query.addEventListener("input", () => {
    clearTimeout(timer);
    timer = setTimeout(() => cb.onQuery(query.value), 200);
  });
  body.append(query);

  if (state.items.length === 0) {
    body.append(el("p", { class: "note" }, ["No findings. The scan ran — see the line above."]));
  } else if (state.visible.length === 0) {
    body.append(
      el("p", { class: "note" }, [
        state.query === ""
          ? "No finding in the selected states."
          : "No finding matches the filter in the selected states.",
      ]),
    );
  }

  for (const [category, items] of state.groups) {
    const list = el("ul", {});
    for (const item of items) {
      const entry = el(
        "button",
        {
          type: "button",
          class: `entry o-${item.finding.outcome}`,
          "data-key": item.key,
          "aria-current": item.key === state.selected ? "true" : undefined,
        },
        [
          el("span", { class: "meta" }, [
            el("span", { class: "num", "aria-hidden": "true" }, [String(item.number)]),
            el("span", { class: "sr-only" }, [`Finding ${item.number}.`]),
            ...badges(item),
            el("span", { class: "rule" }, [item.finding.rule_id]),
          ]),
          el("span", { class: "msg" }, [item.finding.message]),
        ],
      );
      if (state.unplaced.has(item.key)) {
        entry.append(
          el("span", { class: "note" }, [
            "No marker: it applies to the document, or the element is not rendered.",
          ]),
        );
      }
      entry.addEventListener("click", () => cb.onSelect(item.key));
      list.append(el("li", {}, [entry]));
    }
    body.append(group(category, `${categoryLabel(category)} (${items.length})`, [list], state, cb));
  }

  // „Nicht prüfbar" ist eine eigene sichtbare Kategorie, kein weggelassener
  // Rest — das ist der fachliche Kern gegenüber Score-Werkzeugen.
  if (state.scopes.length > 0) {
    body.append(
      group(
        "scopes",
        `Unreachable scopes (${state.scopes.length})`,
        [
          el(
            "ul",
            {},
            state.scopes.map((scope) =>
              el("li", {}, [
                el("p", { class: "note" }, [
                  `${scope.reason}: ${scope.src ?? "(no src)"} — not decidable automatically.`,
                ]),
              ]),
            ),
          ),
        ],
        state,
        cb,
      ),
    );
  }

  if (state.notRun.length > 0) {
    body.append(
      group(
        "notrun",
        `Rules that did not run (${state.notRun.length})`,
        [
          el(
            "ul",
            {},
            state.notRun.map((run) =>
              el("li", {}, [
                el("p", { class: "note" }, [
                  `${run.ruleId} — ${notRunLabel(run.notRun)}${run.reason ? `: ${run.reason}` : ""}`,
                ]),
              ]),
            ),
          ),
        ],
        state,
        cb,
      ),
    );
  }

  if (state.weight !== null) body.append(weightSection(state.weight, state.weightOpen, cb));

  body.scrollTop = scrollTop;
}

/** Was eine Messung am Ankerpunkt über die Sichtbarkeit des Elements sagt. */
export type Visibility =
  | { kind: "visible" }
  | { kind: "covered"; by: string }
  | { kind: "offscreen" }
  | { kind: "not-rendered" }
  | { kind: "unknown" };

function visibilityText(visibility: Visibility): string {
  switch (visibility.kind) {
    case "visible":
      return "Visible at the anchor point.";
    case "covered":
      return `Covered at the anchor point by ${visibility.by}.`;
    case "offscreen":
      return "Outside the viewport.";
    case "not-rendered":
      return "Not rendered — it has no box in the layout.";
    default:
      return "Visibility not measured.";
  }
}

export interface PopoverCallbacks {
  onReveal(): void;
  onDetails(): void;
  onClose(): void;
}

/** Baut das Popover zu einem Marker neu. */
export function renderPopover(
  popover: HTMLElement,
  item: Item,
  visibility: Visibility,
  cb: PopoverCallbacks,
): void {
  popover.replaceChildren();

  const close = el("button", { type: "button", class: "close", id: "liveaudit-pop-close" }, [
    "Close",
  ]);
  close.addEventListener("click", cb.onClose);

  popover.append(
    el("div", { class: "head" }, [
      el("h2", { class: "pop-title", id: "liveaudit-popover-title" }, [
        `Finding ${item.number}: ${item.finding.rule_id}`,
      ]),
      close,
    ]),
    el("p", { class: "pop-meta" }, badges(item)),
    el("p", { class: "pop-msg" }, [item.finding.message]),
  );

  const facts = el("dl", { class: "pop-dl" });
  const addFact = (term: string, value: string): void => {
    facts.append(el("dt", {}, [term]), el("dd", {}, [value]));
  };
  addFact("State", `${item.finding.outcome.toUpperCase()} — ${outcomeGloss(item.finding.outcome)}`);
  addFact("Severity", severityLabel(item.finding.severity));
  if (item.finding.wcag !== undefined && item.finding.wcag.length > 0) {
    const level =
      item.finding.wcag_level === undefined ? "" : ` (Level ${item.finding.wcag_level})`;
    addFact("WCAG", `${item.finding.wcag.join(", ")}${level}`);
  }
  if (item.scanned.parent !== null) addFact("Document", `Same-origin frame #${item.documentId}`);
  addFact("Position", visibilityText(visibility));
  popover.append(facts);

  if (item.finding.help !== undefined) {
    popover.append(el("p", { class: "note" }, [item.finding.help]));
  }
  if (item.finding.snippet !== undefined) {
    popover.append(el("pre", { class: "snippet" }, [item.finding.snippet]));
  }
  if (item.finding.suggestion !== undefined) {
    popover.append(el("p", { class: "note" }, [`Suggestion: ${item.finding.suggestion}`]));
  }

  const reveal = el("button", { type: "button", class: "action", id: "liveaudit-pop-reveal" }, [
    "Reveal element",
  ]);
  reveal.addEventListener("click", cb.onReveal);
  const details = el("button", { type: "button", class: "action", id: "liveaudit-pop-details" }, [
    "Details in the list",
  ]);
  details.addEventListener("click", cb.onDetails);
  popover.append(el("div", { class: "actions" }, [reveal, details]));
}
