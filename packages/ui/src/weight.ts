/**
 * Der Inhalt des Abschnitts „Page weight": Gewicht nach Art, Ladezeiten, fremde
 * Herkünfte nach Anbieter und was im `<head>` den Aufbau anhält.
 *
 * Eigener Einstieg (`dist/weight.js`), geladen beim ersten Aufklappen. Die
 * Anbieterliste und die Regel, was aufhält, kommen aus `web-checks` über
 * `@casoon/page-resources-wasm`; hier wird gesammelt, gezählt und beschriftet.
 *
 * Nur Zahlen und Zuordnungen, keine Grenzwerte: Ein Budget, gegen das gemessen
 * wird, gehört mit auditmysites `[budgets]` an eine gemeinsame Stelle.
 */

import {
  type PageWeight,
  sizeKnown,
  WEIGHT_CATEGORIES,
  type WeightBucket,
  type WeightCategory,
} from "@casoon/a11y-browser/weight";
import initWasm, {
  classifyUrls,
  isBlockingScript,
  isBlockingStylesheetMedia,
  rulesetVersion,
  type ThirdPartyCategory,
} from "@casoon/page-resources-wasm";
import { el, kb } from "./views.ts";

/** Eine Messung: das Gewicht und die Einträge, aus denen es entstand. */
export interface Messung {
  weight: PageWeight;
  entries: readonly PerformanceResourceTiming[];
  /** Dateien von LiveAudit selbst. */
  own: readonly string[];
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

const PROVIDER_LABEL: Record<ThirdPartyCategory | "unknown", string> = {
  analytics: "Analytics",
  advertising: "Advertising",
  tag_manager: "Tag managers",
  social: "Social",
  video_embed: "Video embeds",
  maps: "Maps",
  fonts: "Fonts",
  cdn: "CDNs",
  consent_platform: "Consent platforms",
  unknown: "Unknown",
};

/** Ob die Einordnung bereitsteht. Ein Fehlschlag bleibt bis zum Neuladen der Seite. */
let stand: "laedt" | "bereit" | "fehlt" = "laedt";
let ladung: Promise<void> | null = null;

/** Zeichnet den Abschnitt nach `ziel`, und noch einmal, sobald die Einordnung bereitsteht. */
export function zeichne(ziel: HTMLElement, messung: Messung): void {
  male(ziel, messung);
  if (stand !== "laedt") return;
  ladung ??= initWasm().then(
    () => {
      stand = "bereit";
    },
    () => {
      stand = "fehlt";
    },
  );
  void ladung.then(() => male(ziel, messung));
}

function male(ziel: HTMLElement, messung: Messung): void {
  const { weight } = messung;
  ziel.replaceChildren(
    nachArt(weight),
    zeiten(weight),
    el("h4", {}, ["Other origins by provider"]),
    ...nachAnbieter(messung),
    el("h4", {}, ["Render-blocking in <head>"]),
    ...aufhaltend(messung),
    ...hinweise(weight).map(notiz),
  );
}

function notiz(text: string): HTMLElement {
  return el("p", { class: "note" }, [text]);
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

function zeile(titel: string, anfragen: string, groesse: string, kopf = false): HTMLElement {
  return el("tr", {}, [
    el(kopf ? "th" : "td", kopf ? { scope: "row" } : {}, [titel]),
    el("td", {}, [anfragen]),
    el("td", {}, [groesse]),
  ]);
}

function tabelle(titel: string, spalte: string, teile: HTMLElement[]): HTMLElement {
  return el("table", { class: "weight-table" }, [
    el("caption", { class: "sr-only" }, [titel]),
    el("thead", {}, [
      el("tr", {}, [
        el("th", { scope: "col" }, [spalte]),
        el("th", { scope: "col" }, ["Requests"]),
        el("th", { scope: "col" }, ["Size"]),
      ]),
    ]),
    ...teile,
  ]);
}

function nachArt(weight: PageWeight): HTMLElement {
  const zeilen = WEIGHT_CATEGORIES.filter((k) => weight.buckets[k].requests > 0).map((k) =>
    zeile(WEIGHT_LABEL[k], String(weight.buckets[k].requests), size(weight.buckets[k])),
  );
  if (weight.inline.css > 0)
    zeilen.push(zeile("Inline CSS (part of HTML)", "—", kb(weight.inline.css)));
  if (weight.inline.js > 0)
    zeilen.push(zeile("Inline JS (part of HTML)", "—", kb(weight.inline.js)));

  return tabelle("Page weight by type", "Type", [
    el("tbody", {}, zeilen),
    el("tfoot", {}, [
      zeile("Total", String(weight.total.requests), size(weight.total), true),
      zeile("Other origins", String(weight.thirdParty.requests), size(weight.thirdParty), true),
    ]),
  ]);
}

function zeiten({ timings: t }: PageWeight): HTMLElement {
  return el("dl", { class: "weight-dl" }, [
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
}

function hinweise(weight: PageWeight): string[] {
  return [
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
}

/** Was statt eines Ergebnisses dasteht, solange die Einordnung nicht lief. */
function nichtGelaufen(): HTMLElement {
  return notiz(
    stand === "laedt"
      ? "Checking…"
      : "Not checked: page_resources_wasm_bg.wasm did not load. It has to be served next to weight.js.",
  );
}

function nachAnbieter({ entries, own }: Messung): HTMLElement[] {
  const fremde = entries.filter(
    (e) => !own.includes(e.name) && new URL(e.name).origin !== location.origin,
  );
  if (fremde.length === 0) return [notiz("No requests to other origins so far.")];
  if (stand !== "bereit") return [nichtGelaufen()];

  // Kategorie → Anbieter; Unbekannte stehen mit ihrem Host da.
  const gruppen = new Map<string, Map<string, WeightBucket>>();
  const treffer = classifyUrls(fremde.map((e) => e.name));
  fremde.forEach((entry, i) => {
    const m = treffer[i];
    const kategorie = m?.category ?? "unknown";
    const name = m?.name ?? new URL(entry.name).host;
    const anbieter = gruppen.get(kategorie) ?? new Map<string, WeightBucket>();
    const bucket = anbieter.get(name) ?? { requests: 0, bytes: 0, unknown: 0 };
    bucket.requests += 1;
    if (sizeKnown(entry)) bucket.bytes += entry.encodedBodySize;
    else bucket.unknown += 1;
    gruppen.set(kategorie, anbieter.set(name, bucket));
  });

  const teile = Object.entries(PROVIDER_LABEL).flatMap(([kategorie, label]) => {
    const anbieter = gruppen.get(kategorie);
    if (anbieter === undefined) return [];
    return el("tbody", {}, [
      el("tr", {}, [el("th", { scope: "rowgroup", colspan: 3 }, [label])]),
      ...[...anbieter]
        .sort(([, a], [, b]) => b.bytes - a.bytes || b.requests - a.requests)
        .map(([name, bucket]) => zeile(name, String(bucket.requests), size(bucket))),
    ]);
  });
  return [
    tabelle("Other origins by provider", "Provider", teile),
    notiz(
      `Provider list as of ${rulesetVersion()}. Unknown means the host is not in that list, nothing more.`,
    ),
  ];
}

/**
 * Skripte und Stylesheets im `<head>`, die den Aufbau anhalten.
 *
 * Geurteilt wird nach den Attributen, wie sie jetzt dastehen. Zwei Dinge weiß
 * nur der Browser: Ein per Skript eingefügtes `<script>` ist asynchron, auch
 * ohne Attribut — deshalb `async` als Eigenschaft. Und ein Stylesheet, das erst
 * nach dem Laden von `print` auf `all` wechselt, hat nicht aufgehalten — das
 * sagt `renderBlockingStatus`, wo es ihn gibt.
 */
function aufhaltend({ entries, own }: Messung): HTMLElement[] {
  if (stand !== "bereit") return [nichtGelaufen()];

  const frei = new Set(
    entries
      .filter(
        (e) => (e as { renderBlockingStatus?: string }).renderBlockingStatus === "non-blocking",
      )
      .map((e) => e.name),
  );
  const funde: [art: string, url: string][] = [];
  for (const node of document.head.querySelectorAll<HTMLScriptElement | HTMLLinkElement>(
    'script[src], link[rel~="stylesheet" i][href]',
  )) {
    if (node instanceof HTMLScriptElement) {
      if (!node.noModule && isBlockingScript(node.getAttribute("type"), node.async, node.defer))
        funde.push(["Script", node.src]);
    } else if (
      !node.disabled &&
      !node.relList.contains("alternate") &&
      isBlockingStylesheetMedia(node.getAttribute("media"))
    ) {
      funde.push(["Stylesheet", node.href]);
    }
  }
  const liste = funde.filter(([, url]) => !own.includes(url) && !frei.has(url));
  if (liste.length === 0) return [notiz("No script or stylesheet in <head> holds back rendering.")];
  return [
    el(
      "ul",
      { class: "weight-list" },
      liste.map(([art, url]) => el("li", {}, [`${art}: ${kurz(url)}`])),
    ),
  ];
}

/** Eigene Dateien als Pfad, fremde mit Host. */
function kurz(url: string): string {
  const { origin, host, pathname } = new URL(url);
  return origin === location.origin ? pathname : host + pathname;
}
