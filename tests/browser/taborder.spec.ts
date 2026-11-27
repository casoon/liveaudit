/**
 * Die Tab-Reihenfolge auf der Seite.
 *
 * Die Nummern werden aus dem DOM berechnet, ohne Fokus zu bewegen. Belegt wird
 * das gegen die Wahrheit: der Taste, die tatsächlich gedrückt wird.
 */

import { expect, test } from "@playwright/test";
import { HOST, naechsterRahmen, oeffne, zeige } from "./helpers";

const SEITE = "/tests/browser/fixtures/taborder.html";

test("die Nummern folgen der tatsächlichen Tabreihenfolge", async ({ page, browserName }) => {
  test.skip(browserName === "webkit", "Safari tabt standardmäßig nur zu Formularfeldern.");
  // Erst die Taste, auf der noch unberührten Seite: Der Fokus kommt von außen,
  // und der Layer liegt noch nicht im Tab-Pfad.
  await oeffne(page, SEITE);
  const tatsaechlich: string[] = [];
  for (let i = 0; i < 5; i++) {
    await page.keyboard.press("Tab");
    tatsaechlich.push(await page.evaluate(() => document.activeElement?.id ?? ""));
  }
  expect(tatsaechlich).toEqual(["e", "d", "a", "b", "c"]);

  await oeffne(page, SEITE);
  await zeige(page);
  await page.locator(`${HOST} #liveaudit-taborder`).click();
  await naechsterRahmen(page);

  const nummern = await page.locator(`${HOST} .tabno`).evaluateAll((badges) =>
    badges.map((b) => {
      const r = b.getBoundingClientRect();
      return { text: b.textContent, x: r.left + r.width / 2, y: r.top + r.height / 2 };
    }),
  );
  expect(nummern).toHaveLength(5);

  for (const [i, id] of tatsaechlich.entries()) {
    const ziel = await page.evaluate((elementId) => {
      const r = document.getElementById(elementId)?.getBoundingClientRect();
      return r === undefined ? null : { x: r.right, y: r.top };
    }, id);
    const badge = nummern.find((n) => n.text === String(i + 1));
    expect(badge, `Nummer ${i + 1}`).toBeDefined();
    expect(Math.abs((badge?.x ?? 0) - (ziel?.x ?? 0))).toBeLessThanOrEqual(2);
    expect(Math.abs((badge?.y ?? 0) - (ziel?.y ?? 0))).toBeLessThanOrEqual(2);
  }
});

test("der Schalter lässt sich per Tastatur bedienen und behält dabei den Fokus", async ({
  page,
}) => {
  await oeffne(page, SEITE);
  await zeige(page);
  await page.evaluate(() => document.getElementById("b")?.focus());
  const schalter = page.locator(`${HOST} #liveaudit-taborder`);
  await expect(schalter).toHaveAttribute("aria-pressed", "false");

  await schalter.focus();
  await page.keyboard.press("Enter");
  await expect(schalter).toHaveAttribute("aria-pressed", "true");
  await expect(schalter).toBeFocused();
  await expect(page.locator(`${HOST} .tabno`)).toHaveCount(5);

  await page.keyboard.press("Enter");
  await expect(page.locator(`${HOST} .tabno`)).toHaveCount(0);
});
