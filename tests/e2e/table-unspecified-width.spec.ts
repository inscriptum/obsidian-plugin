import { expect, test } from "@playwright/test";
import { noteDoc, table } from "./fixtures/docs";
import { mount, openHarness } from "./helpers";

test("empty cells without explicit widths stay visible after editing and reopening", async ({ page }) => {
  await openHarness(page);
  await mount(page, noteDoc(table([["", "", ""], ["", "", ""]])));
  const cells = page.locator(".texto-editor table tr:first-child th");
  await expect(cells).toHaveCount(3);
  const widths = () => cells.evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().width));
  expect((await widths()).every((width) => width >= 25)).toBe(true);
  await cells.first().click();
  await page.keyboard.type("text");
  const content = await page.evaluate(() => window.__e2e.editor!.getJSON());
  await mount(page, content);
  expect((await widths()).every((width) => width >= 25)).toBe(true);
});
