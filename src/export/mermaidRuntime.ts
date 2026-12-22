import purify from "dompurify/dist/purify.min.js?raw";
import { scrubStyleCss } from "./styleScrub";

const runner = `
(function () {
  if (typeof mermaid === 'undefined') return;
  const sources = Array.from(document.querySelectorAll('pre.mermaid-source'));
  const slots = sources.slice();
  let revision = 0;
  let queue = Promise.resolve();
  async function render(current) {
    if (revision !== current) return;
    const theme = document.body.classList.contains('theme-dark') ? 'dark' : 'default';
    // Match the editor's HTML label metrics for flowcharts. Only plain
    // single-line labels can be converted losslessly to inert SVG text.
    // Other diagrams use Mermaid's SVG label renderer as before.
    async function draw(id, code, htmlLabels) {
      mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', theme, htmlLabels });
      const result = await mermaid.render(id, code);
      if (!htmlLabels) return result.svg;
      const fragment = document.createElement('template');
      fragment.innerHTML = result.svg;
      for (const label of fragment.content.querySelectorAll('foreignObject')) {
        const width = Number(label.getAttribute('width'));
        const height = Number(label.getAttribute('height'));
        const text = label.textContent.trim();
        if (!text) { label.remove(); continue; }
        if (!label.closest('g.node') || height !== 24 || !(width > 0) ||
            label.querySelector('br, img, b, i, strong, em, code, a')) {
          return draw(id, code, false);
        }
        const plain = document.createElementNS('http://www.w3.org/2000/svg', 'text');
        plain.setAttribute('x', String(width / 2));
        plain.setAttribute('y', String(height / 2));
        plain.setAttribute('text-anchor', 'middle');
        plain.setAttribute('dominant-baseline', 'central');
        plain.setAttribute('class', 'nodeLabel');
        plain.textContent = text;
        label.replaceWith(plain);
      }
      return fragment.innerHTML;
    }
    for (let i = 0; i < sources.length; i++) {
      const source = sources[i];
      const id = 'export-mermaid-' + i + '-' + current;
      try {
        const code = source.textContent || '';
        const markup = await draw(id, code, /^\\s*(graph|flowchart)\\b/.test(code));
        const clean = DOMPurify.sanitize(markup, { USE_PROFILES: { svg: true, svgFilters: true }, FORBID_TAGS: ['foreignObject', 'image', 'a'] });
        const template = document.createElement('template');
        template.innerHTML = clean;
        const svg = template.content.querySelector('svg');
        if (!svg) throw new Error('Missing SVG');
        for (const el of svg.querySelectorAll('*')) {
          for (const attr of Array.from(el.attributes)) {
            if ((attr.name === 'href' || attr.name === 'xlink:href') && !attr.value.startsWith('#')) el.removeAttribute(attr.name);
            if (/^(?:style|fill|stroke|filter|clip-path|mask|marker-start|marker-mid|marker-end)$/i.test(attr.name) && /url\\s*\\(|@|\\\\/i.test(attr.value) && !/^url\\(\\s*#[a-z0-9_-]+\\s*\\)$/i.test(attr.value)) el.removeAttribute(attr.name);
          }
        }
        for (const style of svg.querySelectorAll('style')) {
          const css = scrubStyleCss(style.textContent || '');
          if (css.trim()) style.textContent = css; else style.remove();
        }
        const figure = document.createElement('figure');
        figure.className = 'mermaid-figure';
        const align = source.getAttribute('data-align');
        if (align && align !== 'left') figure.setAttribute('data-align', align);
        figure.appendChild(svg);
        if (revision !== current) return;
        slots[i].replaceWith(figure);
        slots[i] = figure;
      } catch (_) {
        source.dataset.renderError = 'true';
      } finally {
        document.getElementById('d' + id)?.remove();
        document.getElementById('i' + id)?.remove();
      }
    }
  }
  function refresh() {
    const current = ++revision;
    queue = queue.then(() => render(current), () => render(current));
  }
  document.addEventListener('export-scheme-change', refresh);
  refresh();
})();`;

// The scrub lives in a real module (shared with the Node renderer) and is
// embedded into the browser script via its compiled source; the Fixed CDN
// bytes and local sanitizer/runner are trusted, never document content.
export const MERMAID_CDN_URL = "https://cdn.jsdelivr.net/npm/mermaid@12.4.0/dist/mermaid.min.js";
export const MERMAID_CDN_INTEGRITY = "sha384-n1jHfucCtiftsu9hl/KCcarRUTI3jLj33rYUj5vXdu3PkUfNVZh6p9TcXnwiHLv/";
export const MERMAID_EXPORT_SCRIPT = `${purify}\nvar scrubStyleCss = ${scrubStyleCss.toString()};\n${runner}`;
