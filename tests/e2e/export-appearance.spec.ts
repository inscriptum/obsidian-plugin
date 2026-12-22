import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { taskList } from "./fixtures/docs";
import { openHarness } from "./helpers";

const content = (text: string) => [{ type: "text", text }];
const paragraph = { type: "paragraph", content: content("A paragraph with enough text to check line wrapping on a narrow screen. Пример текста.") };
const doc = { type: "noteDoc", content: [
  { type: "heading", attrs: { level: 2 }, content: content("Reading sample") },
  paragraph,
  taskList([{ text: "Done", checked: true }, { text: "Pending" }]),
  { type: "blockquote", content: [paragraph] },
  { type: "table", content: [{ type: "tableRow", content: Array.from({ length: 5 }, () => ({ type: "tableCell", content: [paragraph] })) }] },
] };

for (const width of [390, 1280]) for (const palette of ["dark", "light"]) {
  for (const [name, path] of Object.entries({ Default: "", Inscriptum: process.env.INSCRIPTUM_THEME, Community: process.env.COMMUNITY_THEME })) {
    if (path === undefined) continue;
    test(`${name} ${palette} at ${width}`, async ({ page }, info) => {
      const themeCss = path ? readFileSync(path, "utf8") : "";
      await page.setViewportSize({ width, height: 900 });
      await page.emulateMedia({ colorScheme: palette === "dark" ? "dark" : "light" });
      await page.route("https://**", route => route.abort());
      await openHarness(page);
      const result = await page.evaluate(async ({ palette, themeCss, doc }) => {
        document.body.className = "theme-" + palette;
        window.__e2e.mount(doc);
        window.__e2e.editor!.setEditable(false);
        const api = (window as unknown as { __e2eExport: { exportUmWebsite(spec: unknown): Promise<{ folder: string; files: Record<string, string> }> } }).__e2eExport;
        return api.exportUmWebsite({ title: "Reading", pages: [doc], singlePage: true, themeCss });
      }, { palette, themeCss, doc });
      await page.addStyleTag({ content: `body { --font-text-size:16px; --font-text:var(--font-text-theme,sans-serif); --font-interface:var(--font-interface-theme,sans-serif); background:var(--background-primary,${palette === "dark" ? "#1e1e1e" : "white"}); color:var(--text-normal); }
        body:where(.theme-light) { --text-normal:#222; } #app { max-width: min(700px, 90vw); }` });
      if (themeCss) await page.addStyleTag({ content: themeCss });
      const article = page.locator("article.texto-editor");
      const metrics = () => article.evaluate(el => {
        const p = el.querySelector("p")!;
        const style = getComputedStyle(p);
        return { size: parseFloat(style.fontSize), line: parseFloat(style.lineHeight), width: p.getBoundingClientRect().width };
      });
      const checks = () => article.locator("svg.texto-task-check").evaluateAll(icons =>
        icons.map(icon => ({ markup: icon.outerHTML, checked: getComputedStyle(icon.querySelector("path")!).strokeDashoffset === "0px" })),
      );
      const editorChecks = await checks();
      expect(editorChecks.map(icon => icon.checked)).toEqual([true, false]);
      const reading = await metrics();
      const measured = await article.evaluate(el => el.getBoundingClientRect().width);
      await page.screenshot({ path: info.outputPath("reading.png"), fullPage: true });
      await page.route("**/site/*", route => {
        const file = new URL(route.request().url()).pathname.split("/").pop()!;
        return route.fulfill({ body: Buffer.from(result.files[result.folder + "/" + file], "base64"), contentType: file.endsWith(".css") ? "text/css" : "text/html" });
      });
      await page.goto("/site/index.html");
      await expect(page.locator("body")).toHaveClass(new RegExp("theme-" + palette));
      await expect(page.locator('link[href="theme.css"]')).toHaveCount(themeCss ? 1 : 0);
      await expect(page.locator("article table")).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      await page.addStyleTag({ content: `article.texto-editor {width:${measured}px; max-width:none; margin:40px auto;}` });
      expect(await checks()).toEqual(editorChecks);
      for (const [name, checked] of [["Done", true], ["Pending", false]] as const) {
        await expect(article.getByRole("checkbox", { name, exact: true, checked, disabled: true })).toHaveCount(1);
      }
      const exported = await metrics();
      await info.attach("typography", { body: JSON.stringify({ reading, exported }), contentType: "application/json" });
      if (name !== "Community") {
        expect(Math.abs(exported.size - reading.size)).toBeLessThanOrEqual(1);
        expect(Math.abs(exported.line - reading.line)).toBeLessThanOrEqual(2);
        expect(Math.abs(exported.width - reading.width)).toBeLessThanOrEqual(2);
      }
      await page.screenshot({ path: info.outputPath("export.png"), fullPage: true });
      const picker = page.getByRole("combobox", { name: "Color scheme" });
      await expect(picker).toHaveValue("auto");
      const opposite = palette === "dark" ? "light" : "dark";
      await page.emulateMedia({ colorScheme: opposite });
      await expect(page.locator("body")).toHaveClass(new RegExp("theme-" + opposite));
      await picker.selectOption(palette);
      await page.reload();
      await expect(picker).toHaveValue(palette);
      await expect(page.locator("body")).toHaveClass(new RegExp("theme-" + palette));
      await picker.selectOption("auto");
      await expect(page.locator("body")).toHaveClass(new RegExp("theme-" + opposite));
      await expect(page.locator(".export-scheme-warning")).toBeHidden();
    });
  }
}

async function serveThemedSite(page: Page, themeCss: string) {
  await openHarness(page);
  const result = await page.evaluate(async ({ doc, themeCss }) => {
    const api = (window as unknown as { __e2eExport: { exportUmWebsite(spec: unknown): Promise<{ folder: string; files: Record<string, string> }> } }).__e2eExport;
    return api.exportUmWebsite({ title: "Reading", pages: [doc], themeCss });
  }, { doc, themeCss });
  await page.route("**/site/*", route => {
    const file = new URL(route.request().url()).pathname.split("/").pop()!;
    return route.fulfill({ body: Buffer.from(result.files[result.folder + "/" + file], "base64"), contentType: file.endsWith(".css") ? "text/css" : "text/html" });
  });
}

for (const [name, css] of Object.entries({
  inherited: ":root { --background-primary: ivory; --text-normal: navy; }",
  base: ":root { --color-base-00: ivory; --color-base-100: navy; }",
  precedence: ":root { --background-primary: ivory; --text-normal: navy; } body { --color-base-00: red; --color-base-100: green; }",
})) {
  test(`export respects ${name} colors in both modes`, async ({ page }) => {
    await serveThemedSite(page, css);
    await page.goto("/site/index.html");
    for (const mode of ["dark", "light"]) {
      await page.getByRole("combobox").selectOption(mode);
      await expect(page.locator(".export-scheme-warning")).toBeHidden();
      await expect(page.locator("body")).toHaveCSS("background-color", "rgb(255, 255, 240)");
      await expect(page.locator("article")).toHaveCSS("color", "rgb(0, 0, 128)");
    }
  });
}

test("a light-only theme falls back in dark mode and recovers without storage", async ({ page }) => {
  await serveThemedSite(page, ".theme-light { --background-primary: ivory; --text-normal: navy; }");
  await page.addInitScript(() => Object.defineProperty(window, "localStorage", { get() { throw new Error("denied"); } }));
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/site/index.html");
  await expect(page.getByRole("status")).toBeVisible();
  await expect(page.locator("body")).toHaveCSS("background-color", "rgb(30, 30, 30)");
  await page.getByRole("combobox").selectOption("light");
  await expect(page.getByRole("status")).toBeHidden();
  await expect(page.locator("body")).toHaveCSS("background-color", "rgb(255, 255, 240)");
});
