/**
 * Das Konformitäts-Korpus (plan/12): dieselben Fixtures, die auditmysite gegen
 * Chrome und den AX-Baum prüft, laufen hier gegen den Layer in der Seite.
 *
 * Gleiche Crate-Version, anderes Ergebnis — das ist der Adapter-Fehler, den
 * kein Repository allein sieht. Das Korpus liegt in auditmysite
 * (`tests/fixtures/detection_corpus`, Regelkennungen aus `a11y-rules`); sein
 * Ort ist `LIVEAUDIT_CORPUS`, vorgegeben `../auditmysite/...`. Fehlt es, wird
 * übersprungen.
 *
 * Abweichungen sind nicht automatisch Fehler: In der Seite fehlt der native
 * AX-Baum, und manche Fälle brauchen eine Messung, die nur auf Wunsch läuft.
 * Deshalb steht der bekannte Bestand in `konformitaet-baseline.json`; der Test
 * scheitert an **neuen** Abweichungen, nicht an den bekannten. Aktualisieren:
 *
 *   UPDATE_BASELINE=1 pnpm exec playwright test --project=chromium konformitaet
 */

import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { expect, test } from "@playwright/test";

const KORPUS = resolve(
  process.env.LIVEAUDIT_CORPUS ?? "../auditmysite/tests/fixtures/detection_corpus",
);
const BASELINE = join(import.meta.dirname, "konformitaet-baseline.json");

interface Erwartung {
  rule_id: string;
  selector?: string;
  verdict: "violation" | "pass" | "needs_review" | "absent" | "not_applicable" | "errored";
  occurrences?: number;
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

  test("keine neue Abweichung gegenüber der Baseline", async ({ page }) => {
    const abweichungen: string[] = [];
    let geprueft = 0;

    for (const fall of ALLE) {
      // Frische Seite je Fall: Eine Fixture darf Prototypen überschreiben, und das
      // soll den nächsten Fall nicht anstecken.
      await page.goto("/tests/browser/fixtures/sauber.html");
      await page.setContent(fall.html);
      // Fixtures verändern ihr DOM per Timer nach dem Laden; der Scan sieht die Seite, wie das Skript sie hinterlässt.
      await page.waitForTimeout(400);
      const gemeldet = await page.evaluate(
        async ({ erwartungen }) => {
          let r: Awaited<ReturnType<typeof window.LiveAudit.scan>>;
          try {
            r = await window.LiveAudit.scan(document.documentElement, {
              rendering: true,
              focus: true,
              probes: ["paste", "focus", "spacing"],
            });
          } catch (fehler) {
            return [`Scan-Fehler|${String((fehler as Error).message).slice(0, 80)}`];
          }
          const dok = r.documents[0];
          if (dok === undefined) return ["kein Dokument"];
          const laeufe = new Map(dok.report.rule_runs.map((l) => [l.rule_id, l.not_run]));
          const out: string[] = [];

          for (const e of erwartungen) {
            if (e.verdict === "errored") continue;
            const nichtGelaufen = laeufe.get(e.rule_id);
            const treffer = dok.report.findings.filter((b) => {
              if (b.rule_id !== e.rule_id) return false;
              if (e.selector === undefined) return true;
              const el = dok.idToElement.get(Number(b.location?.node));
              try {
                return el?.matches(e.selector) === true;
              } catch {
                return false;
              }
            });
            const aus = (b: { outcome: string }) => b.outcome;
            const n = (o: string) => treffer.filter((b) => aus(b) === o).length;
            const schluessel = `${e.rule_id}|${e.selector ?? ""}|${e.verdict}`;

            if (
              !laeufe.has(e.rule_id) &&
              e.verdict !== "absent" &&
              e.verdict !== "not_applicable"
            ) {
              out.push(`${schluessel}|Regel unbekannt`);
              continue;
            }
            if (nichtGelaufen !== undefined && e.verdict !== "absent") {
              out.push(`${schluessel}|nicht gelaufen: ${nichtGelaufen}`);
              continue;
            }
            switch (e.verdict) {
              case "violation":
                if (n("fail") === 0) {
                  out.push(`${schluessel}|fehlt (${treffer.map(aus).join(",") || "kein Befund"})`);
                } else if (e.occurrences !== undefined && n("fail") !== e.occurrences) {
                  out.push(`${schluessel}|Anzahl ${n("fail")} statt ${e.occurrences}`);
                }
                break;
              case "needs_review":
                // Die Checkliste (`manual/*`) ist hier `UNTESTED` — das ist ihre Aufgabe,
                // kein Abweichen: nicht entscheidbar heißt nicht REVIEW.
                if (n("review") + (e.rule_id.startsWith("manual/") ? n("untested") : 0) === 0) {
                  out.push(`${schluessel}|fehlt (${treffer.map(aus).join(",") || "kein Befund"})`);
                }
                break;
              case "pass":
                if (n("fail") > 0) out.push(`${schluessel}|Verstoß statt pass`);
                break;
              case "absent":
              case "not_applicable":
                if (treffer.length > 0) {
                  out.push(`${schluessel}|Befund ${treffer.map(aus).join(",")}`);
                }
                break;
            }
          }
          return out;
        },
        { erwartungen: fall.erwartungen },
      );
      geprueft += fall.erwartungen.length;
      for (const g of gemeldet) abweichungen.push(`${fall.name}|${g}`);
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
      `Korpus: ${ALLE.length} Fälle, ${geprueft} Erwartungen, ${abweichungen.length} Abweichungen (${neu.length} neu, ${behoben.length} behoben)`,
    );

    if (process.env.UPDATE_BASELINE === "1") {
      writeFileSync(BASELINE, `${JSON.stringify([...abweichungen].sort(), null, 1)}\n`);
      return;
    }
    expect(neu, "neue Abweichungen — Adapter-Fehler oder neuer Fall").toEqual([]);
  });
});
