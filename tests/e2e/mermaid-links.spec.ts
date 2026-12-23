import { expect, test } from "@playwright/test";
import { noteDoc, p } from "./fixtures/docs";
import { mount, openHarness } from "./helpers";

test.use({ hasTouch: true });

const uri = "obsidian://open?file=Guide.md";
const cases = [
  ["flow", 'flowchart TD\n A[Same]-->B[Same]\n click A "obsidian://open?file=Other.um"\n click B "' + uri + '"', "a:last-of-type"],
  ["class", 'classDiagram\n class A\n link A "' + uri + '"', "a"],
  ["state", 'stateDiagram-v2\n A --> B\n click A href "' + uri + '"', "a"],
  ["gantt", 'gantt\n dateFormat YYYY-MM-DD\n Work :a, 2026-01-01, 1d\n click a href "' + uri + '"', 'a text'],
  ["sequence", "sequenceDiagram\n A->>B: Hi\n link A: View @ " + uri, "a"],
  ["kanban", "---\nconfig:\n  kanban:\n    ticketBaseUrl: 'obsidian://open?file=#TICKET#.md'\n---\nkanban\n  todo[Todo]\n    c1[Work]@{ ticket: 'Guide' }", "a"],
];

for (const [kind, code, selector] of cases) {
  test(kind + " opens once by mouse and touch without zoom", async ({ page }) => {
    await openHarness(page);
    await mount(page, noteDoc(p("before"), { type: "mermaid", attrs: { code } }));
    const svg = page.locator(".mermaid-view__svg svg").first();
    const link = svg.locator(selector).last();
    await expect(link).toBeVisible({ timeout: 15000 });
    await link.click({ timeout: 4000 });
    const opens = () => page.evaluate(() => window.__e2eWiki.opens);
    expect(await opens()).toEqual([uri]);
    await svg.click({ position: { x: 2, y: 2 } });
    await expect(page.locator(".texto-extension-mermaid-host")).toHaveClass(/ProseMirror-selectednode/);
    await link.click({ timeout: 4000 });
    await page.evaluate(() => document.body.classList.add("is-phone"));
    await link.tap({ timeout: 4000 });
    expect(await opens()).toEqual([uri, uri, uri]);
    await expect(page.locator(".inscriptum-image-lightbox")).toHaveCount(0);
  });
}

test("Kanban keeps HTTPS, ignores missing tickets and rejects a fixed internal target", async ({ page }) => {
  await openHarness(page);
  for (const base of ["https://example.org/#TICKET#", uri]) {
    const code = `---
config:
  kanban:
    ticketBaseUrl: '${base}'
---
kanban
  todo[Todo]
    c1[First]@{ ticket: 'f-21' }
    c2[No ticket]`;
    await mount(page, noteDoc({ type: "mermaid", attrs: { code } }));
    const links = page.locator(".mermaid-view__svg a");
    await expect(links).toHaveCount(1);
    if (base === uri) {
      await expect(links).not.toHaveAttribute("href");
      await links.click();
      expect(await page.evaluate(() => window.__e2eWiki.opens)).toEqual([]);
    } else {
      await expect(links).toHaveAttribute("href", "https://example.org/f-21");
    }
  }
});

for (const withVaultLink of [false, true]) {
  test(`email and relative links survive rendering and zoom (vault link: ${withVaultLink})`, async ({ page }) => {
    await openHarness(page);
    const code = `flowchart TD
  A[Email] --> B[Guide] --> C[Note]
  click A "mailto:team@example.org"
  click B "../guide.html#setup"
  ${withVaultLink ? 'click C "' + uri + '"' : ""}`;
    await mount(page, noteDoc({ type: "mermaid", attrs: { code } }));
    const svg = page.locator(".mermaid-view__svg svg").first();
    const addresses = ["mailto:team@example.org", "../guide.html#setup"];
    for (const host of [svg, page.locator(".inscriptum-image-lightbox")]) {
      if (host !== svg) {
        await svg.click({ position: { x: 2, y: 2 } });
        await svg.click({ position: { x: 2, y: 2 } });
      }
      await expect(host.locator("a[href]")).toHaveCount(2);
      for (const address of addresses) {
        await expect(host.locator(`a[href="${address}"]`)).toBeVisible();
      }
    }
    expect(await page.evaluate(() => window.__e2eWiki.opens)).toEqual([]);
  });
}

test("progress preserves the source and ticket navigation", async ({ page }) => {
  await openHarness(page);
  const code = `---
config:
  kanban:
    ticketBaseUrl: 'obsidian://open?file=#TICKET#.um'
inscriptum:
  progress:
    done: [closed]
---
kanban
  open[Todo]
    a[First]@{ ticket: 'f-21' }
  closed[Done]
    b[No ticket]`;
  await mount(page, noteDoc({ type: "mermaid", attrs: { code } }));
  await expect(page.locator(".mermaid-view__svg .inscriptum-progress")).toHaveText("1/2 · 50%");
  await page.locator(".mermaid-view__svg a").tap();
  expect(await page.evaluate(() => window.__e2eWiki.opens)).toEqual(["obsidian://open?file=f-21.um"]);
  await expect(page.locator(".inscriptum-image-lightbox")).toHaveCount(0);
  expect(await page.evaluate(() => window.__e2e.docJson())).toMatchObject({
    content: [{ type: "noteTitle" }, { type: "mermaid", attrs: { code } }],
  });
});
