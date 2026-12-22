import { expect, test } from "@playwright/test";
import { openHarness } from "./helpers";

interface ExportPayload {
  folder: string;
  result: {
    missingImages: string[];
    removedAttachments: number;
    droppedDiagrams: number;
    skippedPages: number;
  };
  files: Record<string, string>;
}

/** The harness API returns every captured file base64 (utf-8 first). */
function decodeB64(b64: string): string {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

test.describe("notepad website export", () => {
  test("exports pages and packed assets with an interactive Mermaid SVG", async ({
    page,
  }) => {
    await openHarness(page);
    const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
    const payload = await page.evaluate(async (png): Promise<ExportPayload> => {
      const api = (
        window as unknown as {
          __e2eExport: {
            exportUmWebsite: (spec: unknown) => Promise<ExportPayload>;
          };
        }
      ).__e2eExport;
      return api.exportUmWebsite({
        title: "E2E export",
        summary: "smoke summary",
        assets: [
          { bytesB64: png, filename: "pic.png", mime: "image/png" },
        ],
        pages: [
          {
            type: "noteDoc",
            content: [
              {
                type: "paragraph",
                content: [{ type: "text", text: "first page" }],
              },
              {
                type: "image",
                attrs: { data: { id: "asset:0", filename: "pic.png" } },
              },
            ],
          },
          {
            type: "noteDoc",
            content: [
              { type: "mermaid", attrs: { code: "graph TD\nA --> B" } },
            ],
          },
        ],
      });
    }, png);

    expect(payload.result.droppedDiagrams).toBe(0);
    expect(payload.result.skippedPages).toBe(0);
    expect(payload.folder).toBe("export/E2E-export");

    const index = decodeB64(payload.files["export/E2E-export/index.html"]);
    expect(index).toContain("<title>E2E export</title>");
    expect(index).toContain("first page");
    expect(index).toContain('src="images/image-1.png"');
    // Mermaid source is rendered by the pinned runtime into an inline SVG.
    expect(index).toContain("mermaid@12.4.0/dist/mermaid.min.js");
    expect(index).toContain("class=\"mermaid-source\"");
    expect(index).toContain("function figureFrom(target)");
    expect(index).not.toContain("texto-extension-mermaid");
    // the packed asset was unpacked into images/ byte-for-byte
    expect(payload.files["export/E2E-export/images/image-1.png"]).toBe(
      png,
    );
    // three exported pages → contents drawer with anchor entries; labels
    // mirror the pages' display titles (first line), untitled → "Untitled"
    expect(index).toContain('<section id="page-1" class="export-cover">');
    expect(index).toContain('<a class="toc-item is-cover" href="#page-1"');
    expect(index).toContain('<span class="toc-header">E2E export</span>');
    expect(index).toContain('<span class="toc-header">first page</span>');
    expect(index).toContain('<a class="toc-item is-empty" href="#page-3"');
    expect(index).toContain("<span class=\"toc-header\">Untitled</span>");
    expect(index).toContain('class="icon-menu"');

    // load the exported page with its real stylesheet and images served
    // from the capture — the checks below then cover the rendered page,
    // not just strings
    await page.route("**/main.css", (route) =>
      route.fulfill({
        body: Buffer.from(
          payload.files["export/E2E-export/main.css"],
          "base64",
        ),
        contentType: "text/css",
      }),
    );
    await page.route("**/images/**", (route) => {
      // relative srcs resolve under the harness page's directory — match
      // the captured file by path suffix, not by full pathname
      const path = new URL(route.request().url()).pathname;
      const suffix = path.slice(path.indexOf("/images/")); // /images/…
      const key = Object.keys(payload.files).find((k) => k.endsWith(suffix));
      if (key == null) return route.fulfill({ status: 404, body: "" });
      return route.fulfill({
        body: Buffer.from(payload.files[key], "base64"),
        contentType: path.endsWith(".svg") ? "image/svg+xml" : "image/png",
      });
    });
    // Exercise the same pinned browser build without depending on CDN uptime.
    await page.route("https://cdn.jsdelivr.net/npm/mermaid@12.4.0/dist/mermaid.min.js", (route) =>
      route.fulfill({ path: "node_modules/mermaid/dist/mermaid.min.js", contentType: "text/javascript" }),
    );
    await page.setContent(index, { waitUntil: "load" });

    // the drawer carries the navigator styles, not bare markup
    await expect(page.locator(".toc-drawer")).toHaveCSS(
      "background-color",
      "rgb(242, 243, 245)",
    );
    // Mermaid renders to an inline SVG figure after the lightbox script has
    // initialized; the viewer also decorates this asynchronously added figure.
    await expect
      .poll(() => page.locator("figure.mermaid-figure svg").count())
      .toBe(1);

    const svg = page.locator("figure.mermaid-figure svg");
    await expect(svg).toHaveAttribute("viewBox", "4 4 168 152");
    await expect(svg.locator("foreignObject")).toHaveCount(0);
    await expect(svg.locator("text.nodeLabel")).toHaveText(["A", "B"]);
    const initial = await svg.getAttribute("id");
    await page.getByRole("combobox").selectOption("dark");
    await expect(svg).not.toHaveAttribute("id", initial!);
    await expect(svg).toHaveCount(1);
    await expect(page.locator(".toc-drawer")).not.toHaveCSS("box-shadow", "none");
    await expect(page.locator(".toc-drawer")).not.toHaveCSS("border-right-color", "rgb(221, 221, 221)");
    await page.getByRole("combobox").selectOption("light");
    await expect(svg).toHaveAttribute("id", /-3$/);

    const image = page.locator("article figure img").first();
    await image.evaluate(img => img.closest("details")!.querySelector("summary")!.click());
    await image.click();
    const viewer = page.locator(".site-lightbox img");
    await expect(viewer).toBeVisible();
    const bounds = await viewer.boundingBox();
    expect(bounds!.width).toBeCloseTo(bounds!.height, 0);
    expect(bounds!.height).toBeGreaterThan(page.viewportSize()!.height * 0.9);
    await viewer.click();
    await expect(viewer).toBeVisible();
    await page.mouse.click(bounds!.x - 10, bounds!.y + 50);
    await expect(viewer).toHaveCount(0);

    // the drawer actually toggles: click ☰, expect the drawer open; a
    // link click closes it
    await expect(page.locator(".toc-drawer")).not.toHaveClass(/is-open/);
    await page.click(".toc-toggle");
    await expect(page.locator(".toc-drawer")).toHaveClass(/is-open/);
    await page.click('.toc-drawer a[href="#page-2"]');
    await expect(page.locator(".toc-drawer")).not.toHaveClass(/is-open/);
    // Esc closes too, returning focus to the toggle (the focused link
    // just disappeared)
    await page.click(".toc-toggle");
    await page.keyboard.press("Escape");
    await expect(page.locator(".toc-drawer")).not.toHaveClass(/is-open/);
    await expect(page.locator(".toc-toggle")).toBeFocused();

    // figure lightbox: click a figure (mermaid diagram here, same markup as
    // images) — the overlay carries the enlarged object; cursors come from
    // the real stylesheet
    await page.locator(".toc-toggle").click();
    await page.getByRole("button", { name: "Expand all pages" }).click();
    await page.locator(".toc-toggle").click();
    const mermaidFigure = page.locator("figure.mermaid-figure");
    await expect(mermaidFigure).toHaveCSS("cursor", "zoom-in");
    await mermaidFigure.click();
    const lightbox = page.locator(".site-lightbox");
    await expect(lightbox).toBeVisible();
    await expect(lightbox).toHaveCSS("cursor", "zoom-out");
    await expect(lightbox.locator("svg")).toHaveCount(1);
    await expect(lightbox.locator(".site-lightbox__close")).toBeVisible();
    // a click on the object itself never closes — only the dark background
    await lightbox.locator("svg").click();
    await expect(lightbox).toBeVisible();
    await lightbox.click({ position: { x: 5, y: 5 } });
    await expect(lightbox).toHaveCount(0);

    // Esc does not leak to the drawer: with the drawer open beneath, the
    // first Esc closes only the lightbox, the second closes the drawer
    await page.click(".toc-toggle");
    await expect(page.locator(".toc-drawer")).toHaveClass(/is-open/);
    await mermaidFigure.click();
    await expect(lightbox).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(lightbox).toHaveCount(0);
    await expect(page.locator(".toc-drawer")).toHaveClass(/is-open/);
    await page.keyboard.press("Escape");
    await expect(page.locator(".toc-drawer")).not.toHaveClass(/is-open/);

    // the corner ✕ closes as well
    await mermaidFigure.click();
    await expect(lightbox).toBeVisible();
    await lightbox.locator(".site-lightbox__close").click();
    await expect(lightbox).toHaveCount(0);

    // keyboard parity: figures are focusable openers, Enter opens, the focus
    // moves into the viewer (Tab stays on the ✕) and returns to the figure
    await expect(mermaidFigure).toHaveAttribute("role", "button");
    await expect(mermaidFigure).toHaveAttribute("tabindex", "0");
    await mermaidFigure.focus();
    await page.keyboard.press("Enter");
    await expect(lightbox).toBeVisible();
    await expect(lightbox.locator(".site-lightbox__close")).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(lightbox.locator(".site-lightbox__close")).toBeFocused();
    // a link under the viewer is unreachable: Tab never leaves the viewer
    await expect(page.locator(".toc-toggle")).not.toBeFocused();
    await page.keyboard.press("Escape");
    await expect(lightbox).toHaveCount(0);
    await expect(mermaidFigure).toBeFocused();
    // Space opens too
    await page.keyboard.press("Space");
    await expect(lightbox).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(lightbox).toHaveCount(0);
    await expect(mermaidFigure).toBeFocused();
  });
});

test("full notepad folding respects navigation, saved state and URL overrides", async ({ page, browser }) => {
  await openHarness(page);
  const payload = await page.evaluate(async (): Promise<ExportPayload> => {
    const api = (window as unknown as { __e2eExport: { exportUmWebsite: (spec: unknown) => Promise<ExportPayload> } }).__e2eExport;
    return api.exportUmWebsite({ title: "Fold test", pages: [
      { type: "noteDoc", content: [
        { type: "heading", attrs: { level: 1 }, content: [{ type: "text", text: "First page" }] },
        { type: "paragraph", content: [{ type: "text", text: "First body" }] },
      ] },
      { type: "noteDoc", content: [{ type: "paragraph" }] },
    ] });
  });
  const html = decodeB64(payload.files[`${payload.folder}/index.html`]);
  const css = Buffer.from(payload.files[`${payload.folder}/main.css`], "base64");
  const url = "/fold-export/index.html";
  await page.route("**/fold-export/index.html*", (route) => route.fulfill({ body: html, contentType: "text/html" }));
  await page.route("**/fold-export/main.css", (route) => route.fulfill({ body: css, contentType: "text/css" }));
  await page.goto(url);
  const pages = page.locator(".export-page");
  await expect(pages).toHaveCount(2);
  await expect(page.locator("#page-1.export-cover")).toBeVisible();
  await expect(page.locator("#page-1 summary")).toHaveCount(0);
  await expect(page.locator("#page-1 h1")).toHaveCSS("font-size", "40px");
  await expect(page.locator("#page-1")).toHaveCSS("border-top-style", "none");
  await expect(pages.first().locator("summary svg")).toHaveAttribute("stroke-width", "0.5");
  await expect(page.locator(".toc-drawer .page-fold-controls")).toHaveCount(1);
  await page.setViewportSize({ width: 375, height: 812 });
  await expect(page.locator("#page-1.export-cover")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.locator(".toc-toggle").click();
  await expect(page.getByRole("button", { name: "Expand all pages" })).toBeVisible();
  await page.locator(".toc-toggle").click();
  await page.setViewportSize({ width: 1280, height: 720 });
  await expect(pages.nth(0)).not.toHaveAttribute("open", "");
  await expect(pages.nth(1)).not.toHaveAttribute("open", "");
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(pages.first()).toHaveCSS("border-top-color", "rgba(0, 0, 0, 0)");
  await expect(pages.first()).toHaveCSS("width", "844px");
  await expect(pages.first()).toHaveCSS("height", "85px");
  const picker = page.getByRole("combobox", { name: "Color scheme" });
  await expect(page.locator('.export-scheme [data-mode="auto"]')).toBeVisible();
  await picker.selectOption("light");
  await expect(page.locator('.export-scheme [data-mode="light"]')).toBeVisible();
  await picker.selectOption("dark");
  await expect(page.locator('.export-scheme [data-mode="dark"]')).toBeVisible();
  await picker.selectOption("auto");
  for (const reducedMotion of ["no-preference", "reduce"] as const) {
    await page.emulateMedia({ reducedMotion });
    for (const opening of [true, false]) {
      const state = await pages.first().evaluate(async el => {
        el.querySelector("summary")!.click();
        const fade = el.querySelector("summary")!.getAnimations().concat(el.querySelector(".export-page__content")!.getAnimations()).find(a => a.effect?.getTiming().duration === 110);
        if (fade) await new Promise<void>(resolve => fade.addEventListener("finish", () => resolve(), { once: true }));
        return { open: el.hasAttribute("open"), moving: el.getAnimations().some(a => a instanceof Animation && a.effect?.getTiming().duration === 280) };
      });
      expect(state).toEqual({ open: opening, moving: reducedMotion === "no-preference" });
      await expect.poll(() => new URL(page.url()).hash).toBe(opening ? "#page-2" : "");
      await pages.first().evaluate(el => Promise.allSettled(el.getAnimations().map(a => a.finished)).then(() => undefined));
    }
  }
  await page.emulateMedia({ reducedMotion: "no-preference", colorScheme: "light" });
  await expect(pages.nth(1).locator(".export-page__label")).toHaveText("Untitled");
  await expect(pages.nth(0).locator(".export-page__leader")).toBeVisible();
  await expect(pages.nth(0).locator(".export-page__meta")).toContainText("4 words");
  await expect(pages.nth(0).locator(".export-page__order")).toHaveText("1");
  await expect(pages.nth(1).locator(".export-page__meta")).toContainText("Empty");
  await expect(pages.nth(1).locator(".export-page__order")).toHaveText("2");
  await pages.nth(0).locator("summary").focus();
  await page.keyboard.press("Enter");
  await expect(pages.nth(0)).toHaveAttribute("open", "");
  await expect(pages.nth(0).locator(".export-page__meta")).toBeHidden();
  await expect(pages.nth(1)).not.toHaveAttribute("open", "");
  await page.reload();
  await expect(pages.nth(0)).toHaveAttribute("open", "");
  await expect(pages.nth(1)).not.toHaveAttribute("open", "");
  await page.goto(`${url}?pages=open`);
  for (const item of await pages.all()) await expect(item).toHaveAttribute("open", "");
  await page.goto(`${url}?pages=closed`);
  await pages.last().locator(".export-page__content").evaluate(el => { el.style.minHeight = "200vh"; });
  await page.locator(".toc-toggle").click();
  await page.locator('.toc-drawer a[href="#page-3"]').click();
  await expect.poll(() => page.locator("#page-3").evaluate(el => el.getBoundingClientRect().top)).toBeLessThanOrEqual(49);
  await page.reload();
  await expect(pages.nth(0)).not.toHaveAttribute("open", "");
  await expect(pages.nth(1)).toHaveAttribute("open", "");
  await expect(page.locator("#page-1.export-cover")).toBeVisible();
  await page.locator(".toc-toggle").click();
  await page.getByRole("button", { name: "Expand all pages" }).click();
  for (const item of await pages.all()) await expect(item).toHaveAttribute("open", "");
  await page.getByRole("button", { name: "Collapse all pages" }).click();
  for (const item of await pages.all()) await expect(item).not.toHaveAttribute("open", "");
  const savedBeforePrint = await page.evaluate(() => localStorage.getItem(`inscriptum-page-folds:${location.pathname}`));
  await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
  for (const item of await pages.all()) await expect(item).toHaveAttribute("open", "");
  await page.emulateMedia({ media: "print" });
  await expect(pages.first().locator(".export-page__content")).toBeVisible();
  await expect(pages.first().locator("summary")).toBeHidden();
  await expect(page.locator(".page-fold-controls")).toBeHidden();
  await page.waitForTimeout(50);
  await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
  await page.waitForTimeout(50);
  await page.emulateMedia({ media: "screen" });
  for (const item of await pages.all()) await expect(item).not.toHaveAttribute("open", "");
  expect(await page.evaluate(() => localStorage.getItem(`inscriptum-page-folds:${location.pathname}`))).toBe(savedBeforePrint);
  await expect(page.locator("#page-1.export-cover")).toBeVisible();
  await page.locator('.toc-drawer a[href="#page-2"]').click();
  await expect(pages.nth(0)).toHaveAttribute("open", "");
  await page.goto(`${url}?pages=invalid`);
  await expect(pages.nth(0)).toHaveAttribute("open", "");

  const noScript = await browser.newContext({ javaScriptEnabled: false });
  const noScriptPage = await noScript.newPage();
  await noScriptPage.route("**/fold-export/index.html*", (route) => route.fulfill({ body: html, contentType: "text/html" }));
  await noScriptPage.goto(`http://127.0.0.1:4599${url}`);
  for (const item of await noScriptPage.locator(".export-page").all()) await expect(item).toHaveAttribute("open", "");
  await expect(noScriptPage.getByRole("button", { name: "Expand all pages" })).toBeHidden();
  await noScript.close();

  const noStorage = await browser.newContext();
  await noStorage.addInitScript(() => {
    Object.defineProperty(window, "localStorage", { get: () => { throw new Error("storage unavailable"); } });
  });
  const noStoragePage = await noStorage.newPage();
  await noStoragePage.route("**/fold-export/index.html*", (route) => route.fulfill({ body: html, contentType: "text/html" }));
  await noStoragePage.goto(`http://127.0.0.1:4599${url}`);
  await expect(noStoragePage.locator(".export-page").first()).not.toHaveAttribute("open", "");
  await noStoragePage.locator(".toc-toggle").click();
  await noStoragePage.getByRole("button", { name: "Expand all pages" }).click();
  await expect(noStoragePage.locator(".export-page").first()).toHaveAttribute("open", "");
  await noStorage.close();
});
