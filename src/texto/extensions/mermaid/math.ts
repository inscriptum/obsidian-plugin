import type { LiteElement } from "@mathjax/src/mjs/adaptors/lite/Element.js";
import { mathjax } from "@mathjax/src/mjs/mathjax.js";
import { TeX } from "@mathjax/src/mjs/input/tex.js";
import { SVG } from "@mathjax/src/mjs/output/svg.js";
import { liteAdaptor } from "@mathjax/src/mjs/adaptors/liteAdaptor.js";
import { RegisterHTMLHandler } from "@mathjax/src/mjs/handlers/html.js";
import { MathJaxTexFont } from "@mathjax/mathjax-tex-font/mjs/svg.js";
import "@mathjax/src/mjs/input/tex/ams/AmsConfiguration.js";
import { parse, render } from "pele";

const adaptor = liteAdaptor();
RegisterHTMLHandler(adaptor);

export function createMathResolver() {
  const doc = mathjax.document("", {
    InputJax: new TeX({ packages: ["base", "ams"] }),
    OutputJax: new SVG({ fontCache: "none", fontData: MathJaxTexFont }),
  });
  return (tex: string, size: number) => {
    try {
      const container = doc.convert(tex, { display: false }) as LiteElement;
      const svg = adaptor.tags(container, "svg")[0];
      const [, , w, h] = String(adaptor.getAttribute(svg, "viewBox")).split(/\s+/).map(Number);
      const width = w * size / 1000;
      const height = h * size / 1000;
      if (!(width > 0 && height > 0)) return undefined;
      adaptor.setAttribute(svg, "width", String(width));
      adaptor.setAttribute(svg, "height", String(height));
      return { svg: adaptor.outerHTML(svg), width, height };
    } catch {
      return undefined;
    }
  };
}

// Let Pele identify formulas and font sizes. The offline reader needs only their paths.
export function exportFormulas(code: string) {
  const resolve = createMathResolver();
  const formulas = new Map<string, ReturnType<typeof resolve>>();
  render(parse(code), {
    images: false, links: false,
    math(tex, size) {
      const key = JSON.stringify([tex, size]);
      if (!formulas.has(key)) formulas.set(key, resolve(tex, size));
      return formulas.get(key);
    },
  });
  return formulas.size ? JSON.stringify([...formulas]) : undefined;
}
