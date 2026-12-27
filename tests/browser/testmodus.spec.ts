/**
 * Test-Modus: umkehrbare Darstellungen zum Selbstprüfen.
 *
 * Belegt wird, dass die Schalter wirken, sich vollständig zurücknehmen lassen
 * und den geprüften Teilbaum nicht anfassen (keine Attribute am Element).
 */

import { execFileSync } from "node:child_process";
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

test("der Formulartest listet ungültige Felder und sendet nichts", async ({ page }) => {
  await oeffne(page, "/tests/browser/fixtures/formulare.html");
  await zeige(page);
  let gesendet = false;
  page.on("request", (r) => {
    if (r.url().includes("/gesendet")) gesendet = true;
  });
  await page.locator(`${HOST} #liveaudit-test-forms`).click();
  const lies = () =>
    page.evaluate(
      (h) =>
        [
          ...(document.querySelector(h)?.shadowRoot?.querySelectorAll(".root > div > div > div") ??
            []),
        ].map((e) => e.textContent ?? ""),
      HOST,
    );
  await expect.poll(async () => (await lies()).length).toBe(4);
  const zeilen = await lies();
  // Verbunden ist, was die Validierung gesetzt hat oder `aria-errormessage` nennt.
  expect(zeilen.find((z) => z.includes("#ort"))).toContain("linked “Please enter your city.”");
  expect(zeilen.find((z) => z.includes("#plz"))).toContain("linked “Please enter your zip code.”");
  // Ein Text, der vorher schon dastand, ist womöglich nur ein Hinweis.
  expect(zeilen.find((z) => z.includes("#name"))).toContain(
    "described by “As on your passport.”, unchanged by validation",
  );
  expect(zeilen.find((z) => z.includes("#mail"))).toContain("message not linked");
  expect(gesendet).toBe(false);
  await page.locator(`${HOST} .root > div > button`, { hasText: "End" }).click();
  await expect(page.locator(`${HOST} #liveaudit-test-forms`)).toHaveAttribute(
    "aria-pressed",
    "false",
  );
});

test("der Formulartest behauptet ohne Formular nichts", async ({ page }) => {
  await page.locator(`${HOST} #liveaudit-test-forms`).click();
  await expect(
    page.locator(`${HOST} .root > div`, { hasText: "No form on this page" }),
  ).toContainText("Nothing was checked.");
});

test("fehlt testmode.js neben dem Bundle, sagt es die Seitenleiste", async ({ page }) => {
  await page.route("**/testmode.js", (route) => route.fulfill({ status: 404, body: "" }));
  await page.locator(`${HOST} #liveaudit-test-nocss`).click();
  await expect(page.locator(`${HOST} .panel [role="status"]`).first()).toContainText(
    "Test mode did not load.",
  );
});

test("die Demo der Projektseite bringt den Test-Modus mit", async ({ page }) => {
  // Kopiert, was der Seitenbau kopiert; die Dateien sind ignoriert.
  execFileSync(process.execPath, ["scripts/site-demo.js"]);
  await page.reload();
  await page.evaluate(async () => {
    const pfad = "/site/public/demo/inspector.js";
    await (await import(pfad)).enable().show();
  });
  const knopf = page.locator(`${HOST} #liveaudit-test-nocss`);
  await knopf.click();
  await expect(knopf).toHaveAttribute("aria-pressed", "true");
});
