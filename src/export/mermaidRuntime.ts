import purify from "dompurify/dist/purify.min.js?raw";

const runner = `
(function () {
  if (typeof mermaid === 'undefined') return;
  mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', theme: 'default', htmlLabels: false });
  // Style-element sanitizer. Mermaid 12 renders SVG without fill attributes —
  // the diagram's colors live in one <style> element that legitimately holds
  // selectors and @keyframes, so removing the element wholesale (the old rule)
  // painted every diagram default-black. The scrub keeps that CSS but strips
  // everything a style element could use to fetch or leak: url( references,
  // @import rules, backslash escape sequences and script schemes. Removals
  // never cross ; { } boundaries, so the CSS stays structurally balanced, and
  // the do-while re-runs until stable because deleting a backslash can
  // re-assemble a token (ur\\l( → url().
  function scrubStyleCss(text) {
    var prev;
    do {
      prev = text;
      text = text
        .replace(/\\/\\*[\\s\\S]*?\\*\\//g, '')
        .replace(/\\\\/g, '')
        .replace(/@import\\b[^;{}]*;?/gi, '')
        .replace(/[^;{}]*url\\s*\\([^;{}]*/gi, '')
        .replace(/(?:javascript|vbscript)\\s*:/gi, '');
    } while (text !== prev);
    return text;
  }
  (async function () {
    const sources = document.querySelectorAll('pre.mermaid-source');
    for (let i = 0; i < sources.length; i++) {
      const source = sources[i];
      const id = 'export-mermaid-' + i;
      try {
        const result = await mermaid.render(id, source.textContent || '');
        const clean = DOMPurify.sanitize(result.svg, { USE_PROFILES: { svg: true, svgFilters: true }, FORBID_TAGS: ['foreignObject', 'image', 'a'] });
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
        source.replaceWith(figure);
      } catch (_) {
        source.dataset.renderError = 'true';
      } finally {
        document.getElementById('d' + id)?.remove();
        document.getElementById('i' + id)?.remove();
      }
    }
  })();
})();`;

// Fixed CDN bytes and local sanitizer/runner are trusted, never document content.
export const MERMAID_CDN_URL = "https://cdn.jsdelivr.net/npm/mermaid@12.4.0/dist/mermaid.min.js";
export const MERMAID_CDN_INTEGRITY = "sha384-n1jHfucCtiftsu9hl/KCcarRUTI3jLj33rYUj5vXdu3PkUfNVZh6p9TcXnwiHLv/";
export const MERMAID_EXPORT_SCRIPT = `${purify}\n${runner}`;
