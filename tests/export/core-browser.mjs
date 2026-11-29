import assert from "node:assert/strict";
import http from "node:http";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright";

const server = http.createServer(async (request, response) => {
  if (/^\/[a-zA-Z0-9_.-]+\.mjs$/.test(request.url)) {
    const bundle = await readFile(new URL(`../../dist/export-core${request.url}`, import.meta.url));
    response.writeHead(200, { "content-type": "text/javascript" });
    response.end(bundle);
  } else {
    response.writeHead(200, { "content-type": "text/html" });
    response.end("<!doctype html><html><body></body></html>");
  }
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage();
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  const result = await page.evaluate(async () => {
    const { exportDocument } = await import("/core.mjs");
    const doc = (text) => ({ type: "noteDoc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] });
    return exportDocument({ title: "Notebook", created: "2026-01-01T00:00:00Z", modified: "2026-01-01T00:00:00Z", pages: [{ document: doc("Cover"), order: 0, title: "Cover" }, { document: doc("Page"), order: 1, title: "Page" }], foldPages: true, showContents: true }, { resolveImage: () => null });
  });
  assert.match(result.html, /Page/);
  await page.setContent(result.html);
  assert.equal(await page.locator(".toc-item").count(), 2);
  assert.equal(await page.locator(".export-page").count(), 1);
  await page.locator(".export-page summary").click();
  assert.equal(await page.locator(".export-page").evaluate((el) => el.open), true);
  console.log("Portable browser export passed");
} finally {
  await browser.close();
  await new Promise((resolve) => server.close(resolve));
}
