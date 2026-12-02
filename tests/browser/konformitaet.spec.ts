/**
 * Das Konformitäts-Korpus (plan/12): dieselben Fixtures, die auditmysite gegen
 * Chrome und den AX-Baum prüft, laufen hier gegen den Layer in der Seite.
 *
 * Gleiche Crate-Version, anderes Ergebnis — das ist der Adapter-Fehler, den
 * kein Repository allein sieht. Das Korpus liegt in barrierlab (`corpus/`, neben
 * `a11y-rules`), und zwar in der Revision, die `korpus-revision.txt` festhält. Sein
 * Ort ist `LIVEAUDIT_CORPUS`, vorgegeben `../barrierlab/corpus`; steht der
 * Checkout auf einer anderen Revision, scheitert der Lauf, außer `LIVEAUDIT_CORPUS`
 * ist gesetzt. Fehlt das Korpus, wird übersprungen.
 *
 * Abweichungen sind nicht automatisch Fehler: In der Seite fehlt der native
 * AX-Baum, und manche Fälle brauchen eine Messung, die nur auf Wunsch läuft.
 * Deshalb steht der bekannte Bestand in `konformitaet-baseline.json`; der Test
 * scheitert an **neuen** Abweichungen, nicht an den bekannten. Aktualisieren:
 *
 *   UPDATE_BASELINE=1 pnpm exec playwright test --project=chromium konformitaet
 */

import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { expect, test } from "@playwright/test";

const KORPUS = resolve(process.env.LIVEAUDIT_CORPUS ?? "../barrierlab/corpus");
const BASELINE = join(import.meta.dirname, "konformitaet-baseline.json");
const REVISION = readFileSync(join(import.meta.dirname, "korpus-revision.txt"), "utf8").trim();

/** Was der Checkout meldet; `undefined`, wenn das Korpus nicht in einem Git-Checkout liegt. */
function checkoutRevision(): string | undefined {
  try {
    return execFileSync("git", ["-C", KORPUS, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  } catch {
    return undefined;
  }
}

/**
 * Was dieser Host im Korpus nicht bedient: Stylesheets kennt der Collector nicht.
 * `tier:semantics`, `tier:rendering` und `probe:paste` laufen (die Sonde wird angefordert).
 */
const NICHT_BEDIENT = new Set(["tier:stylesheets"]);

interface Erwartung {
  rule_id: string;
  selector?: string;
  verdict: "violation" | "pass" | "needs_review" | "absent" | "not_applicable" | "errored";
  occurrences?: number;
  /** Was ein Host können muss; sonst überspringt er die Erwartung. */
  requires?: string[];
}

const VIEWPORTS = [
  { width: 1280, height: 800, farbschema: "light" as const },
  { width: 390, height: 844, farbschema: "light" as const },
  { width: 1280, height: 800, farbschema: "dark" as const },
];

/** Was der Scan zu einer Erwartung gefunden hat — über alle Dokumente (Frames inklusive). */
interface Zaehlung {
  bekannt: boolean;
  nichtGelaufen: string | undefined;
  fail: number;
  review: number;
  untested: number;
  gesamt: number;
}

/** Läuft in der Seite. */
async function zaehlen(erwartungen: Erwartung[]): Promise<Zaehlung[] | string> {
  let r: Awaited<ReturnType<typeof window.LiveAudit.scan>>;
  try {
    r = await window.LiveAudit.scan(document.documentElement, {
      rendering: true,
      focus: true,
      probes: ["paste", "focus", "spacing"],
    });
  } catch (fehler) {
    return String((fehler as Error).message).slice(0, 80);
  }
  return erwartungen.map((e) => {
    const z: Zaehlung = {
      bekannt: false,
      nichtGelaufen: undefined,
      fail: 0,
      review: 0,
      untested: 0,
      gesamt: 0,
    };
    let alleNichtGelaufen = true;
    for (const dok of r.documents) {
      const lauf = dok.report.rule_runs.find((l) => l.rule_id === e.rule_id);
      if (lauf !== undefined) {
        z.bekannt = true;
        if (lauf.not_run === undefined) alleNichtGelaufen = false;
        else z.nichtGelaufen ??= lauf.not_run;
      }
      for (const b of dok.report.findings) {
        if (b.rule_id !== e.rule_id) continue;
        if (e.selector !== undefined) {
          // `iframe#x [frame] input#y`: der Befund liegt im Dokument dieses Frames.
          const teile = e.selector.split(" [frame] ");
          if (teile.length > 1 !== (dok.id !== 0)) continue;
          const el = dok.idToElement.get(Number(b.location?.node));
          try {
            if (el?.matches(teile[teile.length - 1] as string) !== true) continue;
          } catch {
            continue;
          }
        }
        z.gesamt += 1;
        if (b.outcome === "fail" || b.outcome === "review" || b.outcome === "untested") {
          z[b.outcome] += 1;
        }
      }
    }
    if (!alleNichtGelaufen) z.nichtGelaufen = undefined;
    return z;
  });
}

function faelle(): { name: string; html: string; erwartungen: Erwartung[] }[] {
  try {
    return readdirSync(KORPUS)
      .filter((f) => f.endsWith(".expected.json"))
      .sort()
      .map((f) => {
        const fall = JSON.parse(readFileSync(join(KORPUS, f), "utf8"));
        const name = f.replace(/\.expected\.json$/, "");
        return {
          name,
          html: readFileSync(join(KORPUS, `${name}.html`), "utf8"),
          erwartungen: fall.expectations ?? [],
        };
      });
  } catch {
    return [];
  }
}

const ALLE = faelle();

test.describe("Konformitäts-Korpus", () => {
  test.skip(ALLE.length === 0, `kein Korpus unter ${KORPUS} (LIVEAUDIT_CORPUS)`);
  test.setTimeout(600_000);

  test("das Korpus steht auf der festgehaltenen Revision", () => {
    const ist = checkoutRevision();
    test.skip(
      process.env.LIVEAUDIT_CORPUS !== undefined || ist === undefined,
      "eigener Ort oder kein Git-Checkout",
    );
    expect(ist, "`git -C ../barrierlab checkout` auf die Revision aus korpus-revision.txt").toBe(
      REVISION,
    );
  });

  test("keine neue Abweichung gegenüber der Baseline", async ({ page }) => {
    const abweichungen: string[] = [];
    let geprueft = 0;
    let uebersprungen = 0;

    for (const fall of ALLE) {
      // Frische Seite je Fall: Eine Fixture darf Prototypen überschreiben, und das
      // soll den nächsten Fall nicht anstecken.
      // auditmysite scannt mehrere Viewports und führt die Befunde zusammen;
      // hier dasselbe: Desktop, schmal und dunkel, je Erwartung gilt das Maximum.
      const laeufe: Zaehlung[][] = [];
      let scanFehler: string | undefined;
      for (const groesse of VIEWPORTS) {
        await page.setViewportSize({ width: groesse.width, height: groesse.height });
        await page.emulateMedia({ colorScheme: groesse.farbschema });
        await page.goto("/tests/browser/fixtures/sauber.html");
        await page.setContent(fall.html);
        // Fixtures verändern ihr DOM per Timer nach dem Laden; der Scan sieht
        // die Seite, wie das Skript sie hinterlässt.
        await page.waitForTimeout(400);
        const z = await page.evaluate(zaehlen, fall.erwartungen);
        if (typeof z === "string") scanFehler = z;
        else laeufe.push(z);
      }
      geprueft += fall.erwartungen.length;
      if (scanFehler !== undefined && laeufe.length === 0) {
        abweichungen.push(`${fall.name}|Scan-Fehler|${scanFehler}`);
        continue;
      }
      fall.erwartungen.forEach((e, i) => {
        if (e.verdict === "errored") return;
        if (e.requires?.some((r) => NICHT_BEDIENT.has(r))) {
          uebersprungen += 1;
          return;
        }
        const z = laeufe.map((l) => l[i] as Zaehlung);
        const bekanntRegel = z.some((x) => x.bekannt);
        const nichtGelaufen = z.every((x) => x.nichtGelaufen !== undefined)
          ? z[0]?.nichtGelaufen
          : undefined;
        const n = (o: "fail" | "review" | "untested") => Math.max(...z.map((x) => x[o]));
        const gesamt = Math.max(...z.map((x) => x.gesamt));
        const schluessel = `${fall.name}|${e.rule_id}|${e.selector ?? ""}|${e.verdict}`;
        const treffer = () =>
          (["fail", "review", "untested"] as const).filter((o) => n(o) > 0).join(",") ||
          "kein Befund";

        if (!bekanntRegel && e.verdict !== "absent" && e.verdict !== "not_applicable") {
          abweichungen.push(`${schluessel}|Regel unbekannt`);
          return;
        }
        if (nichtGelaufen !== undefined && e.verdict !== "absent") {
          abweichungen.push(`${schluessel}|nicht gelaufen: ${nichtGelaufen}`);
          return;
        }
        switch (e.verdict) {
          case "violation":
            if (n("fail") === 0) abweichungen.push(`${schluessel}|fehlt (${treffer()})`);
            else if (e.occurrences !== undefined && n("fail") !== e.occurrences) {
              abweichungen.push(`${schluessel}|Anzahl ${n("fail")} statt ${e.occurrences}`);
            }
            break;
          case "needs_review":
            // Die Checkliste (`manual/*`) ist hier `UNTESTED` — das ist ihre Aufgabe,
            // kein Abweichen: nicht entscheidbar heißt nicht REVIEW.
            if (n("review") + (e.rule_id.startsWith("manual/") ? n("untested") : 0) === 0) {
              abweichungen.push(`${schluessel}|fehlt (${treffer()})`);
            }
            break;
          case "pass":
            if (n("fail") > 0) abweichungen.push(`${schluessel}|Verstoß statt pass`);
            break;
          case "absent":
          case "not_applicable":
            if (gesamt > 0) abweichungen.push(`${schluessel}|Befund ${treffer()}`);
            break;
        }
      });
    }

    const bekannt = new Set<string>(
      (() => {
        try {
          return JSON.parse(readFileSync(BASELINE, "utf8"));
        } catch {
          return [];
        }
      })(),
    );
    const neu = abweichungen.filter((a) => !bekannt.has(a));
    const behoben = [...bekannt].filter((b) => !abweichungen.includes(b));
    console.log(
      `Korpus: ${ALLE.length} Fälle, ${geprueft} Erwartungen, ${uebersprungen} übersprungen (requires), ${abweichungen.length} Abweichungen (${neu.length} neu, ${behoben.length} behoben)`,
    );

    if (process.env.UPDATE_BASELINE === "1") {
      writeFileSync(BASELINE, `${JSON.stringify([...abweichungen].sort(), null, 1)}\n`);
      return;
    }
    expect(neu, "neue Abweichungen — Adapter-Fehler oder neuer Fall").toEqual([]);
  });
});
