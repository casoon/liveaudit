/**
 * Test-Modus: umkehrbare Darstellungen zum Selbstprüfen.
 *
 * Belegt wird, dass die Schalter wirken, sich vollständig zurücknehmen lassen
 * und den geprüften Teilbaum nicht anfassen (keine Attribute am Element).
 */

import { expect, type Page, test } from "@playwright/test";
import { HOST, naechsterRahmen, oeffne, verbirg, zeige } from "./helpers";

const SEITE = "/tests/browser/fixtures/testmodus.html";

const stil = (page: Page, id: string, eigenschaft: string): Promise<string> =>
  page.evaluate(
    ([i, e]) =>
      getComputedStyle(document.getElementById(i) as Element).getPropertyValue(e as string),
    [id, eigenschaft],
  );

test.beforeEach(async ({ page }) => {
  await oeffne(page, SEITE);
  await zeige(page);
});

test("Textabstand setzt die Werte aus 1.4.12 und nimmt sie zurück", async ({ page }) => {
  const vorher = await stil(page, "plain", "letter-spacing");
  const knopf = page.locator(`${HOST} #liveaudit-test-spacing`);
  await knopf.click();
  await expect(knopf).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => stil(page, "plain", "letter-spacing")).toBe("1.92px");
  expect(await stil(page, "plain", "line-height")).toBe("24px");
  // Der Layer selbst bleibt unberührt.
  expect(
    await page.evaluate(
      (h) => getComputedStyle(document.querySelector(h) as Element).letterSpacing,
      HOST,
    ),
  ).toBe("normal");
  // Kein Attribut am Element, kein neues Inline-Style.
  expect(await page.evaluate(() => document.getElementById("plain")?.getAttributeNames())).toEqual([
    "id",
  ]);

  await knopf.click();
  await expect.poll(() => stil(page, "plain", "letter-spacing")).toBe(vorher);
});

test("Ohne CSS schaltet die Stylesheets der Seite ab und wieder an", async ({ page }) => {
  expect(await stil(page, "plain", "color")).toBe("rgb(10, 20, 30)");
  const knopf = page.locator(`${HOST} #liveaudit-test-nocss`);
  await knopf.click();
  await expect.poll(() => stil(page, "plain", "color")).not.toBe("rgb(10, 20, 30)");
  // Inline-Stile bleiben: Sie am Element zu entfernen wäre eine Mutation.
  expect(await stil(page, "absatz", "color")).toBe("rgb(1, 2, 3)");

  await knopf.click();
  await expect.poll(() => stil(page, "plain", "color")).toBe("rgb(10, 20, 30)");
});

test("Der Layer räumt beim Schließen auf", async ({ page }) => {
  await page.locator(`${HOST} #liveaudit-test-nocss`).click();
  await expect.poll(() => stil(page, "plain", "color")).not.toBe("rgb(10, 20, 30)");
  await verbirg(page);
  await expect.poll(() => stil(page, "plain", "color")).toBe("rgb(10, 20, 30)");
  await naechsterRahmen(page);
});

test("der Durchlauf bewegt den echten Fokus und gibt ihn dem Layer zurück", async ({
  page,
  browserName,
}) => {
  test.skip(browserName === "webkit", "Safari tabt standardmäßig nur zu Formularfeldern.");
  await oeffne(page, "/tests/browser/fixtures/taborder.html");
  await zeige(page);
  await page.locator(`${HOST} #liveaudit-test-walk`).click();
  const hud = page.locator(`${HOST} span`, { hasText: /Stop 1 of \d+/ });
  await expect(hud).toBeVisible();
  // Reihenfolge laut Tab-Test: e, d, a, b, c.
  expect(await page.evaluate(() => document.activeElement?.id)).toBe("e");
  await page.keyboard.press("Alt+ArrowRight");
  expect(await page.evaluate(() => document.activeElement?.id)).toBe("d");
  await page.keyboard.press("Alt+ArrowLeft");
  expect(await page.evaluate(() => document.activeElement?.id)).toBe("e");
  await page.keyboard.press("Escape");
  await expect(hud).toHaveCount(0);
  // Der Fokus war beim Start im Layer (dort liegt der Knopf) und kehrt dorthin zurück.
  await expect(page.locator(`${HOST} #liveaudit-test-walk`)).toBeFocused();
  await expect(page.locator(`${HOST} #liveaudit-test-walk`)).toHaveAttribute(
    "aria-pressed",
    "false",
  );
});
