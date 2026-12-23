import assert from "node:assert/strict";
import http from "node:http";
import { readFile, writeFile } from "node:fs/promises";
import { chromium } from "playwright";

const server = http.createServer(async (request, response) => {
  if (/^\/[a-zA-Z0-9_.-]+\.mjs$/.test(request.url)) {
    try {
      const file = await readFile(new URL(`../../dist/export-core${request.url}`, import.meta.url));
      response.writeHead(200, { "content-type": "text/javascript" });
      response.end(file);
    } catch { response.writeHead(404); response.end(); }
  } else { response.writeHead(200, { "content-type": "text/html" }); response.end("<!doctype html><html><body></body></html>"); }
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const browser = await chromium.launch({ headless: true });
try {
  const port = server.address().port;
  const prepare = await browser.newPage();
  await prepare.goto(`http://127.0.0.1:${port}/`);
  const html = await prepare.evaluate(async () => {
    const { exportDocument } = await import("/core.mjs");
    const codes = [`---
config:
  theme: base
  themeVariables:
    primaryColor: '#ddeeff'
    primaryTextColor: '#123456'
---
flowchart TD
 A["$$x^2$$"]-->B`, "sequenceDiagram\n Alice->>Bob: Hi", "classDiagram\n Animal <|-- Duck", 'xychart-beta\n x-axis [a,b]\n y-axis 0 --> 10\n bar [1,2]', "flowchart TD\n A -->", '</pre><script>window.__injected=1</script>'];
    codes.push("---\ninscriptum:\n  progress:\n    done: [end]\n    color: '#22C55E'\n  kanban:\n    columns:\n      start:\n        bg: '#3B82F6'\n      end:\n        bg: '#22C55E33'\n---\nkanban\n  start[Todo]\n    a[First]\n  end[Done]\n    b[Second]");
    const doc = { type: 'noteDoc', content: codes.map((code) => ({ type: 'mermaid', attrs: { code } })) };
    return (await exportDocument({ title: 'Diagrams', created: '2026-01-01', modified: '2026-01-01', pages: [{ document: doc, order: 0, title: 'Diagrams' }] }, { resolveImage: () => null })).html;
  });
  if (process.env.MERMAID_TEST_HTML) await writeFile(process.env.MERMAID_TEST_HTML, html);
  await prepare.close();
  for (const mobile of [false, true]) {
    const page = await browser.newPage({ viewport: mobile ? { width: 390, height: 844 } : { width: 1200, height: 800 }, isMobile: mobile, hasTouch: mobile });
    let requests = 0;
    await page.route('**/*', (route) => { requests++; return route.abort(); });
    page.on('pageerror', (error) => console.error('pageerror:', error.message));
    await page.setContent(html, { timeout: 60000 });
    try { await page.waitForFunction(() => document.querySelectorAll('figure.mermaid-figure, pre.mermaid-source[data-render-error]').length === 7, null, { timeout: 15000 }); } catch (error) { console.error(await page.evaluate(() => ({ pre:document.querySelectorAll('pre.mermaid-source').length, figure:document.querySelectorAll('figure.mermaid-figure').length, errors:document.querySelectorAll('[data-render-error]').length, mermaid:typeof window.mermaid, purify:typeof window.DOMPurify }))); throw error; }
    assert.equal(await page.locator('figure.mermaid-figure > svg').count(), 5);
    assert.ok((await page.locator("figure.mermaid-figure > svg").evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().height))).every((height) => height > 10));
    assert.equal(await page.locator('pre.mermaid-source[data-render-error]').count(), 2);
    assert.equal(await page.evaluate(() => window.__injected || 0), 0);
    assert.equal(await page.locator(".inscriptum-progress").textContent(), "1/2 · 50%");
    assert.equal(await page.locator(".pele-column > rect").first().getAttribute("fill"), "#3B82F624");
    assert.equal(await page.locator(".inscriptum-progress rect").last().getAttribute("fill"), "#22C55E");
    assert.ok(await page.locator(".pele-math path").count());
    assert.equal(await page.locator(".pele-node > rect").first().evaluate(el => getComputedStyle(el).fill), "rgb(221, 238, 255)");
    assert.equal(await page.locator("figure.mermaid-figure").first().locator(".pele-node .pele-label").last().evaluate(el => getComputedStyle(el).fill), "rgb(18, 52, 86)");
    const formula = page.locator("figure.mermaid-figure > svg .pele-math").first();
    const dimensions = async locator => locator.evaluate(el => {
      const style = getComputedStyle(el);
      return [style.width, style.height, style.boxShadow,
        Number(el.getAttribute("width")), Number(el.getAttribute("height"))];
    });
    const before = await dimensions(formula);
    assert.deepEqual(before.slice(0, 2), ["auto", "auto"]);
    await page.locator("figure.mermaid-figure").first().click();
    const enlarged = await dimensions(page.locator(".site-lightbox .pele-math").first());
    assert.deepEqual(enlarged.slice(0, 2), ["auto", "auto"]);
    assert.equal(enlarged[2], "none");
    assert.equal(requests, 0);
    await page.close();
  }
  const off = await browser.newPage({ javaScriptEnabled: false });
  await off.setContent(html);
  assert.equal(await off.locator('pre.mermaid-source').count(), 7);
  await off.close();
  const csp = await browser.newPage();
  await csp.setContent(html.replace('<head>', '<head><meta http-equiv="Content-Security-Policy" content="default-src \'none\'">'));
  assert.equal(await csp.locator('pre.mermaid-source').count(), 7);
  await csp.close();
  const cspAllowed = await browser.newPage();
  await cspAllowed.setContent(html.replace('<head>', '<head><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\'; style-src \'unsafe-inline\'">'));
  await cspAllowed.waitForFunction(() => document.querySelectorAll('figure.mermaid-figure, pre.mermaid-source[data-render-error]').length === 7, null, { timeout: 30000 });
  assert.equal(await cspAllowed.locator('figure.mermaid-figure > svg').count(), 5);
  await cspAllowed.close();
  console.log('Offline Pele, mobile, network blocking, fallback and CSP passed');
} finally { await browser.close(); await new Promise((resolve) => server.close(resolve)); }
