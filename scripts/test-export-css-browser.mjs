import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';

const kit = resolve('dist/export-node-kit');
const { renderNodeExport, NODE_RENDERER_INPUT_CONTRACT, KIT_MANIFEST } = await import(pathToFileURL(`${kit}/entry.mjs`));
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const output = await renderNodeExport({ contract: NODE_RENDERER_INPUT_CONTRACT, title: 'CSS test', created: '', modified: '', pages: [{ order: 0, title: 'Test', document: { type: 'noteDoc', content: [{ type: 'noteTitle', content: [{ type: 'text', text: 'CSS test' }] }, { type: 'image', attrs: { data: { id: 'media/pic.png', filename: 'pic' } } }] } }], images: [{ id: 'media/pic.png', data: png }] });
const css = await readFile(`${kit}/assets/main.css`);
const url = KIT_MANIFEST.stylesheet.url;
const csp = `default-src 'none'; style-src 'unsafe-inline' ${url}; img-src 'self' data:; font-src 'self' data:`;
const server = createServer((req, res) => {
  if (req.url === '/images/pic.png') { res.writeHead(200, { 'Content-Type': 'image/png' }); res.end(Buffer.from(png, 'base64')); return; }
  res.writeHead(200, { 'Content-Type': 'text/html', 'Content-Security-Policy': csp }); res.end(output.html);
});
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
let browser;
try {
  browser = await chromium.launch({ headless: true, ...(process.env.CHROMIUM_EXECUTABLE ? { executablePath: process.env.CHROMIUM_EXECUTABLE } : {}) });
  const page = await browser.newPage();
  await page.route('https://cdn.jsdelivr.net/**', (route) => route.fulfill({ status: 200, headers: { 'content-type': 'text/css', 'access-control-allow-origin': '*', 'cache-control': 'public, max-age=31536000, immutable' }, body: css }));
  await page.addInitScript(() => { window.blockedStyles = []; document.addEventListener('securitypolicyviolation', (event) => window.blockedStyles.push(event.blockedURI)); });
  await page.goto(`http://127.0.0.1:${server.address().port}/`, { waitUntil: 'networkidle' });
  const status = await page.evaluate(async () => {
    await document.fonts.load("600 32px Inter", "CSS test");
    await document.fonts.ready;
    const image = document.querySelector('article img');
    return { css: !!document.querySelector('link[rel=stylesheet]')?.sheet, image: !!image && image.complete && image.naturalWidth > 0, fonts: [...document.fonts].some((font) => font.family.replace(/["']/g, "") === "Inter" && font.status === "loaded") };
  });
  if (!status.css || !status.image || !status.fonts) throw Error(`Export appearance failed: ${JSON.stringify(status)}`);
  const blocked = await page.evaluate(async (allowed) => {
    for (const url of [allowed.replace('@insum/render-kit@', '@insum/other@'), allowed.replace(/render-kit@[^/]+/, 'render-kit@0.0.0')]) {
      const link = document.createElement('link'); link.rel = 'stylesheet'; link.href = url; document.head.appendChild(link);
    }
    await new Promise((done) => setTimeout(done, 300));
    return window.blockedStyles;
  }, url);
  if (blocked.filter((entry) => entry.startsWith('https://cdn.jsdelivr.net/')).length !== 2) throw Error(`CSP did not block both other package and version: ${JSON.stringify(blocked)}`);
  console.log('Browser verified stylesheet SRI, embedded fonts, image, and CSP version/package restrictions');
} finally { await browser?.close(); await new Promise((ok) => server.close(ok)); }
