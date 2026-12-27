/**
 * Live-Modus: der Ablauf um den Nachscan herum.
 *
 * `live.spec.ts` belegt, dass Befunde nachgeführt werden. Hier geht es um das,
 * was dabei nicht verloren gehen darf — Popover, Fokus, Scrollposition,
 * Tab-Nummern — und um Aufrufe, die sich mit einem laufenden Scan überschneiden.
 */

import { expect, type Page, test } from "@playwright/test";
import { HOST, oeffne } from "./helpers";

const UHR = { debounceMs: 50 };
const NAMENLOS = `${HOST} .marker[aria-label*="buttons/name-missing"]`;
const OHNE_ALT = `${HOST} .marker[aria-label*="images/alt-missing"]`;

async function beobachte(page: Page): Promise<void> {
  await page.evaluate(async (o) => {
    await window.LiveAudit.watch(undefined, o);
  }, UHR);
}

/** Ändert den Bereich um den Dauerbefund und wartet, bis der Nachscan gezeichnet ist. */
async function scanneNach(page: Page, id = "ausserhalb"): Promise<void> {
  await page.evaluate((host) => {
    document.querySelector(host)?.shadowRoot?.querySelector(".evidence")?.classList.add("alt");
  }, HOST);
  await page.evaluate((i) => document.getElementById(i)?.append("neu"), id);
  await expect(page.locator(`${HOST} .evidence:not(.alt)`)).toHaveCount(1);
}

/** Lange genug, dass ein Nachscan gelaufen wäre, wenn noch jemand zusähe. */
const ruhe = (page: Page) => page.waitForTimeout(300);

test.beforeEach(async ({ page }) => {
  await oeffne(page, "/tests/browser/fixtures/live.html");
});

test.describe("während eines Nachscans", () => {
  test.beforeEach(({ page }) => beobachte(page));

  test("bleibt das Popover zum selben Befund offen und bedienbar", async ({ page }) => {
    const popover = page.locator(`${HOST} .popover`);
    await page.locator(NAMENLOS).click();
    await popover.locator("button", { hasText: "Details in the list" }).focus();

    await scanneNach(page);

    await expect(popover).toBeVisible();
    await expect(page.locator(NAMENLOS)).toHaveAttribute("aria-expanded", "true");
    await expect(popover.locator("button", { hasText: "Details in the list" })).toBeFocused();

    await page.keyboard.press("Escape");
    await expect(popover).toBeHidden();
    await expect(page.locator(NAMENLOS)).toBeFocused();
  });

  test("schließt das Popover zu einem behobenen Befund, der Fokus bleibt im Layer", async ({
    page,
  }) => {
    await page.locator(NAMENLOS).click();
    await page.evaluate(() => {
      (document.getElementById("dauerbefund") as HTMLElement).textContent = "Behoben";
    });

    await expect(page.locator(NAMENLOS)).toHaveCount(0);
    await expect(page.locator(`${HOST} .popover`)).toBeHidden();
    await expect(page.locator(`${HOST} .panel`)).toBeFocused();
  });

  test("behalten Marker, Listeneintrag und Andockknopf den Fokus", async ({ page }) => {
    for (const ziel of [
      page.locator(NAMENLOS),
      page.locator(`${HOST} .entry`, { hasText: "buttons/name-missing" }),
      page.locator(`${HOST} .dock-btn[aria-label="Dock left"]`),
      page.locator(`${HOST} .grip`),
    ]) {
      await ziel.focus();
      await scanneNach(page);
      await expect(ziel).toBeFocused();
    }
  });

  test("behält die Liste ihre Scrollposition", async ({ page }) => {
    await page.setViewportSize({ width: 1000, height: 480 });
    const liste = page.locator(`${HOST} .panel-body`);
    await liste.evaluate((e) => {
      e.scrollTop = 200;
    });

    await scanneNach(page);

    expect(await liste.evaluate((e) => e.scrollTop)).toBe(200);
  });

  test("zählt der Teilbaum weder als Rahmen noch als eigenes Dokument", async ({ page }) => {
    await scanneNach(page);

    const nachweis = page.locator(`${HOST} .evidence`);
    await expect(nachweis).not.toContainText("documents");
    const nachgescannt = (await nachweis.textContent())?.match(/^[\d,]+ nodes/)?.[0];

    await page.locator(NAMENLOS).click();
    await expect(page.locator(`${HOST} .pop-dl`)).not.toContainText("Same-origin frame");

    // Der Vollscan derselben Seite kommt auf dieselbe Knotenzahl.
    await page.evaluate(async () => {
      await window.LiveAudit.show();
    });
    await expect(nachweis).toContainText(nachgescannt ?? "keine Knotenzahl");
  });
});

test("ein Befund im Same-Origin-Rahmen nennt weiter seinen Rahmen", async ({ page }) => {
  await oeffne(page, "/tests/browser/fixtures/geometrie.html");
  await page.evaluate(async () => {
    await window.LiveAudit.show();
  });
  await expect(page.locator(`${HOST} .evidence`)).toContainText(/in \d+ documents/);
  const titel = page.locator(`${HOST} .pop-dl`, { hasText: "Same-origin frame #" });
  const marker = page.locator(`${HOST} .marker`);
  let gefunden = false;
  for (let i = 0; i < (await marker.count()) && !gefunden; i++) {
    await marker.nth(i).dispatchEvent("click");
    gefunden = (await titel.count()) > 0;
  }
  expect(gefunden).toBe(true);
});

test("der Schalter zeigt den Live-Modus, sobald er läuft, und nicht länger", async ({ page }) => {
  const schalter = page.locator(`${HOST} #liveaudit-live`);

  await beobachte(page);
  expect(await schalter.isChecked()).toBe(true);
  await page.evaluate(() => window.LiveAudit.unwatch());
  expect(await schalter.isChecked()).toBe(false);

  await schalter.click();
  await expect(page.locator(`${HOST} .live-note`).first()).toContainText("Running.");
  await expect(schalter).toBeChecked();
  await expect(schalter).toBeFocused();
});

test.describe("überschneidende Aufrufe", () => {
  test("hide() während des Scans bleibt dabei", async ({ page }) => {
    const sichtbar = await page.evaluate(async (o) => {
      const zeigt = window.LiveAudit.show();
      window.LiveAudit.hide();
      await zeigt;
      const nachShow = window.LiveAudit.isVisible();

      const beobachtet = window.LiveAudit.watch(undefined, o);
      window.LiveAudit.hide();
      await beobachtet;
      return [nachShow, window.LiveAudit.isVisible()];
    }, UHR);
    expect(sichtbar).toEqual([false, false]);

    await page.evaluate(() => globalThis.fuegeBefundEin());
    await ruhe(page);
    await expect(page.locator(HOST)).toHaveCount(0);
  });

  test("unwatch() während des Scans zeigt den Layer, ohne zu beobachten", async ({ page }) => {
    await page.evaluate(async (o) => {
      const beobachtet = window.LiveAudit.watch(undefined, o);
      window.LiveAudit.unwatch();
      await beobachtet;
    }, UHR);
    await expect(page.locator(NAMENLOS)).toHaveCount(1);

    await page.evaluate(() => globalThis.fuegeBefundEin());
    await ruhe(page);
    await expect(page.locator(OHNE_ALT)).toHaveCount(0);
  });

  test("von zwei Scans zeichnet der jüngere", async ({ page }) => {
    await page.evaluate(async () => {
      await Promise.all([
        window.LiveAudit.show(),
        window.LiveAudit.show(document.getElementById("bereich") as Element),
      ]);
    });
    await expect(page.locator(`${HOST} .panel`)).toBeVisible();
    await expect(page.locator(NAMENLOS)).toHaveCount(0);
  });

  test("show() mit anderem Bereich gilt auch für den laufenden Live-Modus", async ({ page }) => {
    await beobachte(page);
    await page.evaluate(async () => {
      await window.LiveAudit.show(document.getElementById("bereich") as Element);
    });
    await expect(page.locator(NAMENLOS)).toHaveCount(0);

    // Außerhalb: Der alte Prüfbereich darf nicht zurückkommen.
    await page.evaluate(() => document.getElementById("ausserhalb")?.append("neu"));
    await ruhe(page);
    await expect(page.locator(NAMENLOS)).toHaveCount(0);

    // Innerhalb wird weiter beobachtet.
    await page.evaluate(() => {
      const absatz = document.querySelector("#bereich p") as Element;
      absatz.innerHTML = '<img src="data:," width="40" height="40">';
    });
    await expect(page.locator(OHNE_ALT)).toHaveCount(1);
  });
});

test("Tab-Nummern und Fokus-Durchlauf bleiben nach einem Nachscan vollständig", async ({
  page,
  browserName,
}) => {
  test.skip(browserName === "webkit", "Safari tabt standardmäßig nur zu Formularfeldern.");
  await page.evaluate(() => {
    const wirt = document.createElement("div");
    document.getElementById("ausserhalb")?.after(wirt);
    wirt.attachShadow({ mode: "open" }).innerHTML = "<button>Im Shadow Root</button>";
  });
  await beobachte(page);
  await page.locator(`${HOST} #liveaudit-taborder`).click();
  const nummern = () =>
    page
      .locator(`${HOST} .tabno`)
      .evaluateAll((n) => n.map((e) => [e.textContent, (e as HTMLElement).style.left]));
  const vorher = await nummern();
  expect(vorher.length).toBeGreaterThan(3);

  await scanneNach(page, "ausserhalb");
  expect(await nummern()).toEqual(vorher);

  await page.locator(`${HOST} #liveaudit-test-walk`).click();
  const hud = page.locator(`${HOST} .root > div > span`, { hasText: /^Stop / });
  for (let i = 1; i <= vorher.length; i++) {
    await expect(hud).toContainText(`Stop ${i} of ${vorher.length}:`);
    // Auch im Shadow Root landet der Fokus.
    await expect(hud).not.toContainText("did not land");
    await page.keyboard.press("Alt+ArrowRight");
  }
});
