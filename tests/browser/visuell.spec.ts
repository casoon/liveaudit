/**
 * Die visuelle Prüfung (`visual`, `@casoon/visual-wasm`).
 *
 * Mit Screenshot laufen Pixel- und Geometrieregeln; ohne — Host liefert keinen,
 * oder die Quelle ist nicht lesbar — läuft nur die Geometrie, und die
 * Pixelregeln stehen als `capability_missing` im Bericht. Nie als bestanden.
 */

import { expect, test } from "@playwright/test";
import { oeffne } from "./helpers";

interface Lauf {
  findings: { rule_id: string; outcome: string; node_id?: string }[];
  notRun: { rule_id: string; not_run?: string; reason?: string }[];
  ran: string[];
  visual?: { withScreenshot: boolean; screenshotError?: string; boxes: number };
  visualError?: string;
  htmlRuleRuns: number;
}

test.beforeEach(async ({ page }) => {
  await oeffne(page, "/tests/browser/fixtures/visuell.html");
});

async function scanne(
  page: import("@playwright/test").Page,
  quelle: "keine" | "dataurl" | "kaputt",
  dataUrl?: string,
): Promise<Lauf> {
  return page.evaluate(
    async ({ quelle, dataUrl }) => {
      const visual =
        quelle === "keine"
          ? true
          : { screenshot: () => (quelle === "dataurl" ? (dataUrl as string) : "data:image/png;x") };
      // biome-ignore lint/suspicious/noExplicitAny: Test-Zugriff auf die erweiterte Option.
      const ergebnis = await (window.LiveAudit as any).scan(document.documentElement, { visual });
      const d = ergebnis.documents[0];
      const runs = d.report.rule_runs as { rule_id: string; not_run?: string; reason?: string }[];
      return {
        findings: d.report.findings
          .filter((f: { rule_id: string }) => f.rule_id.startsWith("visual/"))
          .map((f: { rule_id: string; outcome: string }) => ({
            rule_id: f.rule_id,
            outcome: f.outcome,
          })),
        notRun: runs.filter((r) => r.rule_id.startsWith("visual/") && r.not_run !== undefined),
        ran: runs
          .filter((r) => r.rule_id.startsWith("visual/") && r.not_run === undefined)
          .map((r) => r.rule_id),
        visual: d.visual,
        visualError: d.visualError,
        htmlRuleRuns: runs.filter((r) => !r.rule_id.startsWith("visual/")).length,
      };
    },
    { quelle, dataUrl },
  );
}

test("ohne Screenshot läuft nur die Geometrie, die Pixelregeln sind nicht gelaufen", async ({
  page,
}) => {
  const lauf = await scanne(page, "keine");
  expect(lauf.visualError).toBeUndefined();
  expect(lauf.visual?.withScreenshot).toBe(false);
  expect(lauf.visual?.boxes).toBeGreaterThan(0);
  // Die Pixelregeln stehen mit Grund als nicht gelaufen, nie als bestanden.
  const fehlend = lauf.notRun.filter((r) => r.not_run === "capability_missing");
  expect(fehlend.map((r) => r.rule_id)).toContain("visual/blank-viewport");
  expect(fehlend.every((r) => r.reason === "no screenshot supplied")).toBe(true);
  expect(lauf.ran).not.toContain("visual/blank-viewport");
  expect(lauf.ran.length).toBeGreaterThan(0); // Geometrie lief
  // Die Paint-Reihenfolge ist da: die Regel läuft, sie ist nicht `capability_missing`.
  expect(lauf.ran).toContain("visual/fixed-obscures-content");
  expect(lauf.notRun.map((r) => r.rule_id)).not.toContain("visual/fixed-obscures-content");
  // Die feste Kopfzeile verdeckt den ersten Verweis: ein Befund zur Prüfung.
  expect(lauf.findings).toContainEqual(
    expect.objectContaining({ rule_id: "visual/fixed-obscures-content", outcome: "review" }),
  );
  expect(lauf.htmlRuleRuns).toBeGreaterThan(0); // der Regelbestand ist unberührt
});

test("mit Screenshot laufen die Pixelregeln", async ({ page }) => {
  const png = (await page.screenshot()).toString("base64");
  const lauf = await scanne(page, "dataurl", `data:image/png;base64,${png}`);
  expect(lauf.visualError).toBeUndefined();
  expect(lauf.visual?.withScreenshot).toBe(true);
  expect(lauf.notRun.filter((r) => r.not_run === "capability_missing")).toEqual([]);
  expect(lauf.ran).toContain("visual/blank-viewport");
});

test("ein unlesbarer Screenshot fällt auf die Geometrie zurück und nennt den Grund", async ({
  page,
}) => {
  const lauf = await scanne(page, "kaputt");
  expect(lauf.visual?.withScreenshot).toBe(false);
  expect(lauf.visual?.screenshotError).toBeTruthy();
  expect(lauf.notRun.some((r) => r.not_run === "capability_missing")).toBe(true);
});

test("das Paket wird erst bei der Anforderung geladen", async ({ page }) => {
  const geladen: string[] = [];
  page.on("request", (r) => {
    if (/visual/.test(r.url())) geladen.push(r.url());
  });
  await page.reload();
  await page.evaluate(async () => {
    await window.LiveAudit.scan(document.documentElement, { rendering: true });
  });
  expect(geladen).toEqual([]);
  await scanne(page, "keine");
  expect(geladen.some((u) => u.endsWith("visual.js"))).toBe(true);
  expect(geladen.some((u) => u.endsWith("visual_wasm_bg.wasm"))).toBe(true);
});
