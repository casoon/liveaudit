/**
 * Seitengewicht in der Seitenleiste — gegen eine Seite mit je einer Datei pro
 * Kategorie. LiveAudits eigenes Bundle und WASM-Modul zählen nicht mit.
 */

import { expect, type Page, test } from "@playwright/test";
import { HOST, oeffne, zeige } from "./helpers";

test("die Seitenleiste zählt die Dateien der Seite nach Kategorie, ohne LiveAudit selbst", async ({
  page,
}) => {
  await oeffne(page, "/tests/browser/fixtures/gewicht.html");
  await page.waitForLoadState("load");
  await zeige(page);

  const abschnitt = page.locator(`${HOST} details.weight`);
  await expect(abschnitt).toHaveCount(1);
  await abschnitt.locator("summary").click();

  const zeile = (typ: string) => abschnitt.locator("tbody tr", { hasText: typ });
  await expect(zeile("CSS").locator("td").nth(1)).toHaveText("1");
  await expect(zeile("Images").locator("td").nth(1)).toHaveText("1");
  // Nur gewicht.js — inspector.js und das WASM-Modul sind herausgerechnet.
  await expect(zeile("JavaScript / WASM").locator("td").nth(1)).toHaveText("1");
  await expect(zeile("HTML").locator("td").nth(2)).toHaveText(/^\d[\d.,]* (B|KB)$/);
  await expect(abschnitt).toContainText("LiveAudit's own files are not counted.");

  // Chromium misst LCP; der Wert steht als Zeit da, nicht als „not measured".
  const lcp = abschnitt
    .locator("dt", { hasText: "Largest contentful paint" })
    .locator("xpath=following-sibling::dd[1]");
  await expect(lcp).toContainText("ms");
});

test("auch der nachgeladene Test-Modus zählt nicht zum Gewicht der Seite", async ({ page }) => {
  await oeffne(page, "/tests/browser/fixtures/gewicht.html");
  await zeige(page);
  await page.locator(`${HOST} details.weight summary`).click();
  const summe = page.locator(`${HOST} details.weight tfoot tr`).first().locator("td").first();
  const vorher = await summe.textContent();

  const knopf = page.locator(`${HOST} #liveaudit-test-spacing`);
  await knopf.click();
  await expect(knopf).toHaveAttribute("aria-pressed", "true");
  await zeige(page);

  await expect(summe).toHaveText(vorher ?? "");
});

test("der aufgeklappte Abschnitt bleibt offen, wenn die Leiste neu zeichnet", async ({ page }) => {
  await oeffne(page, "/tests/browser/fixtures/gewicht.html");
  await zeige(page);
  await page.locator(`${HOST} details.weight summary`).click();
  // Ein Filterwechsel zeichnet die Leiste neu.
  await page.locator(`${HOST} #liveaudit-filter-review[aria-pressed="true"]`).click();
  await expect(page.locator(`${HOST} details.weight`)).toHaveAttribute("open", "");
  await expect(page.locator(`${HOST} details.weight tfoot`)).toBeVisible();
});

/** Öffnet die Seite mit fremden Herkünften, ohne ins Netz zu gehen, und klappt den Abschnitt auf. */
async function oeffneHerkunft(page: Page) {
  await page.route(/googletagmanager|google-analytics/, (route) =>
    route.fulfill({ contentType: "text/javascript", body: "/* leer */" }),
  );
  await page.route("https://static.example.test/**", (route) =>
    route.fulfill({
      contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>',
    }),
  );
  await oeffne(page, "/tests/browser/fixtures/herkunft.html");
  await page.waitForLoadState("load");
  await zeige(page);
  const abschnitt = page.locator(`${HOST} details.weight`);
  await abschnitt.locator("summary").click();
  return abschnitt;
}

test("fremde Herkünfte stehen nach Kategorie und Anbieter da, unbekannte mit ihrem Host", async ({
  page,
}) => {
  const abschnitt = await oeffneHerkunft(page);
  const gruppe = (name: string) =>
    abschnitt.locator("tbody", { has: page.locator('th[scope="rowgroup"]', { hasText: name }) });

  await expect(gruppe("Tag managers")).toContainText("Google Tag Manager");
  await expect(gruppe("Analytics")).toContainText("Google Analytics");
  await expect(gruppe("Unknown")).toContainText("static.example.test");

  // Die Aufschlüsselung ergibt dieselbe Zahl wie die Summe darüber.
  const gesamt = await abschnitt.locator("tfoot tr").nth(1).locator("td").first().textContent();
  const anzahlen = await abschnitt
    .locator('tbody:has(th[scope="rowgroup"]) td:nth-child(2)')
    .allTextContents();
  expect(anzahlen.reduce((summe, n) => summe + Number(n), 0)).toBe(Number(gesamt));
});

test("nur was den Aufbau im head anhält, steht in der Liste", async ({ page }) => {
  const abschnitt = await oeffneHerkunft(page);
  await expect(abschnitt.locator(".weight-list li")).toHaveText([
    "Stylesheet: /tests/browser/fixtures/gewicht.css",
    "Script: www.googletagmanager.com/gtag/js",
  ]);
});

test("lädt die Einordnung nicht, steht „not checked“ da und kein Ergebnis", async ({ page }) => {
  await page.route("**/page_resources_wasm_bg.wasm", (route) =>
    route.fulfill({ status: 404, body: "" }),
  );
  const abschnitt = await oeffneHerkunft(page);
  await expect(abschnitt.locator(".note", { hasText: "Not checked" })).toHaveCount(2);
  await expect(abschnitt).not.toContainText("holds back rendering");
  await expect(abschnitt.locator(".weight-list, th[scope='rowgroup']")).toHaveCount(0);
  // Das Gewicht selbst braucht die Einordnung nicht.
  await expect(abschnitt.locator("tfoot tr")).toHaveCount(2);
});

test("weight.js lädt erst beim Aufklappen, und sein Fehlen steht im Abschnitt", async ({
  page,
}) => {
  let anfragen = 0;
  await page.route("**/weight.js", (route) => {
    anfragen += 1;
    return route.fulfill({ status: 404, body: "" });
  });
  await oeffne(page, "/tests/browser/fixtures/gewicht.html");
  await zeige(page);
  expect(anfragen).toBe(0);
  await page.locator(`${HOST} details.weight summary`).click();
  await expect(page.locator(`${HOST} details.weight`)).toContainText("Details did not load.");
});
