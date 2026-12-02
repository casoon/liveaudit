/**
 * „Nicht gelaufen ist nicht bestanden" — sichtbar in der Seitenleiste.
 *
 * Die Gruppe „Regeln ohne Lauf" galt als ungetestet, weil sie leer blieb:
 * `packages/core` bedient `Semantics`, also liefen alle Regeln. Seit
 * `a11y-rules` 0.7.0 gibt es Tier 3, und ohne den Kontrastdurchgang melden die
 * beiden Kontrastregeln `capability_missing`. Die Gruppe ist damit der
 * Normalfall, nicht die Ausnahme — und genau das ist der fachliche Kern
 * gegenüber Werkzeugen, die Schweigen wie ein Bestehen aussehen lassen.
 */

import { expect, test } from "@playwright/test";
import { HOST, oeffne } from "./helpers";

const GRUPPE = `${HOST} details.group:has(#liveaudit-group-notrun)`;

test.beforeEach(async ({ page }) => {
  await oeffne(page, "/examples/inspector.html");
});

test("ohne Darstellungsdurchgang nennt die Seitenleiste die Tier-3-Regeln", async ({ page }) => {
  await page.evaluate(async () => {
    await window.LiveAudit.show();
  });

  // Kontrast, die Heuristiken über Layout und Geometrie (liveaudit#6) und die
  // Regeln, die Sonden oder Stylesheets brauchen (liveaudit#8).
  await expect(page.locator(`${GRUPPE} h3`)).toHaveText("Rules that did not run (32)");
  const eintraege = await page.locator(`${GRUPPE} li`).allInnerTexts();
  expect(eintraege.join(" ")).toContain("contrast/text-insufficient");
  expect(eintraege.join(" ")).toContain("contrast/text-undetermined");
  expect(eintraege.join(" ")).toContain("targets/size");
  // Der Grund steht dabei, nicht nur die Kennung.
  expect(eintraege.join(" ")).toContain("capability missing");
});

test("mit Darstellungsdurchgang bleiben die Regeln ohne Sonde in der Gruppe", async ({ page }) => {
  await page.evaluate(async () => {
    await window.LiveAudit.show(undefined, { rendering: true });
  });

  // Seit a11y-wasm 0.17.5 stehen auch `color/link-indistinct` und
  // `contrast/control-*` hier, die der Durchgang nicht bedient (barrierlab#291),
  // und `images/css-image-text-alternative`, das Stylesheets braucht.
  // Der Durchgang bedient Kontrast und Geometrie, dazu die beiden lesenden
  // Messungen (Rahmen, Drehung der Wurzel; liveaudit#16). Was bleibt: die
  // Stylesheet-Regeln und die Regeln, deren Messung die Seite berührt und
  // ausdrücklich anzufordern ist (`probes`). Sie bleiben sichtbar, nicht still.
  await expect(page.locator(`${GRUPPE} h3`)).toHaveText("Rules that did not run (17)");
  const eintraege = (await page.locator(`${GRUPPE} li`).allInnerTexts()).join(" ");
  expect(eintraege).not.toContain("contrast/text");
  expect(eintraege).toContain("contrast/control-insufficient");
  expect(eintraege).toContain("text-spacing/clipped");
  expect(eintraege).toContain("focus/obscured-enhanced");
  expect(eintraege).not.toContain("orientation/root-rotated");
  expect(eintraege).not.toContain("frames/cross-origin");
});

test("überschreibt die Seite die Stil-API, läuft der Scan ohne Messung weiter", async ({
  page,
}) => {
  await page.goto("/tests/browser/fixtures/sabotiert.html");
  await page.waitForFunction(() => window.LiveAudit !== undefined);
  const r = await page.evaluate(async () => {
    const s = await window.LiveAudit.scan(document.documentElement, { rendering: true });
    const dok = s.documents[0];
    return {
      fehler: dok?.renderingError,
      kontrast: dok?.report.rule_runs.find((l) => l.rule_id === "contrast/text-insufficient"),
    };
  });
  expect(r.fehler).toContain("sabotaged by the page");
  // Nicht gemessen heißt nicht gelaufen, nie „bestanden".
  expect(r.kontrast?.not_run).toBeDefined();
});
