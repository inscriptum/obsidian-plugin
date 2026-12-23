import { applyFlowchartColors } from "../texto/extensions/mermaid/flowchart";
import { applyBoardColors, boardProgress, boardSource, drawProgress, markMediumPriority } from "../texto/extensions/mermaid/progress";
import peleSource from "pele/global?raw";
import purify from "dompurify/dist/purify.min.js?raw";
import { scrubStyleCss } from "./styleScrub";

const runner = `
(function () {
  if (typeof pele === 'undefined') return;
  const sources = Array.from(document.querySelectorAll('pre.mermaid-source'));
  const slots = sources.slice();
  let revision = 0;
  let queue = Promise.resolve();
  async function render(current) {
    if (revision !== current) return;
    for (let i = 0; i < sources.length; i++) {
      const source = sources[i];
      const id = 'export-mermaid-' + i + '-' + current;
      try {
        const code = source.textContent || '';
        const options = source.dataset.kanban ? JSON.parse(source.dataset.kanban) : undefined;
        const model = pele.parse(boardSource(code, options));
        const formulas = new Map(source.dataset.formulas ? JSON.parse(source.dataset.formulas) : []);
        const math = (tex, size) => formulas.get(JSON.stringify([tex, size]));
        const { svg: markup } = pele.render(model, { math, idPrefix: id, images: false, links: false });
        const clean = DOMPurify.sanitize(markup, { USE_PROFILES: { svg: true, svgFilters: true }, FORBID_TAGS: ['foreignObject', 'image', 'a'] });
        const template = document.createElement('template');
        template.innerHTML = clean;
        const svg = template.content.querySelector('svg');
        if (!svg) throw new Error('Missing SVG');
        svg.id = id;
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
        if (document.body.classList.contains('theme-dark')) {
          svg.style.cssText += ';--pele-bg:#202124;--pele-fg:#eee;--pele-line:#ddd;--pele-muted:#bbb;--pele-surface:#303134;--pele-surface-alt:#424347;--pele-accent:#95baff';
        }
        if (model.type === 'flowchart' && source.dataset.flowchart) {
          applyFlowchartColors(svg, JSON.parse(source.dataset.flowchart));
        }
        if (model.type === 'kanban') {
          markMediumPriority(svg, model.sections);
          drawProgress(svg, boardProgress(model.sections, options === null ? null : options?.progress));
          applyBoardColors(svg, options);
        }
        figure.appendChild(svg);
        if (revision !== current) return;
        slots[i].replaceWith(figure);
        slots[i] = figure;
      } catch (_) {
        source.dataset.renderError = 'true';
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

// Embed the locally pinned browser build. No document text enters this script.
export const MERMAID_RUNNER = `${purify}\nvar applyFlowchartColors = ${applyFlowchartColors.toString()};\nvar applyBoardColors = ${applyBoardColors.toString()};\nvar markMediumPriority = ${markMediumPriority.toString()};\nvar boardSource = ${boardSource.toString()}, boardProgress = ${boardProgress.toString()}, drawProgress = ${drawProgress.toString()};\nvar scrubStyleCss = ${scrubStyleCss.toString()};\n${runner}`;
export const MERMAID_EXPORT_SCRIPT = `${peleSource}\n${MERMAID_RUNNER}`;
