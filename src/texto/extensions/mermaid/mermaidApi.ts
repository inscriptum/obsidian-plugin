import { applyFlowchartColors, flowchartColors } from "./flowchart";
import { applyBoardColors, boardProgress, boardSource, drawProgress, markMediumPriority, boardOptions } from "./progress";
import { parse, render } from "pele";
import { isLightThemeNow } from "./theme";

let renderSeq = 0;

export async function parseMermaid(code: string): Promise<void> {
  parse(boardSource(code, boardOptions(code)));
}

export async function renderMermaid(code: string): Promise<string> {
  const options = boardOptions(code);
  const model = parse(boardSource(code, options));
  const math = code.includes("$$") ? (await import("./math")).createMathResolver() : undefined;
  const { svg } = render(model, { math, idPrefix: `texto-${++renderSeq}-`, images: false });
  const root = parseSvgElement(svg);
  if (!root) throw new Error("Invalid diagram SVG");
  if (!isLightThemeNow()) {
    root.setAttribute("style", root.getAttribute("style") + ";--pele-bg:#202124;--pele-fg:#eee;--pele-line:#ddd;--pele-muted:#bbb;--pele-surface:#303134;--pele-surface-alt:#424347;--pele-accent:#95baff");
  }
  if (model.type === "flowchart") applyFlowchartColors(root, flowchartColors(code));
  if (model.type === "kanban") {
    markMediumPriority(root, model.sections);
    drawProgress(root, boardProgress(model.sections, options === null ? null : options?.progress));
    applyBoardColors(root, options);
  }
  // Pele retains participant links in the model but omits the menu in SVG.
  // Reserve rows under the diagram so links cannot overlap messages.
  if (model.type === "sequence") {
    const [x, y, width, height] = (root.getAttribute("viewBox") ?? "").split(/\s+/).map(Number);
    let extra = 0;
    let menuWidth = width;
    for (const [id, actor] of model.actors) {
      for (const [label, href] of actor.links) {
        if (typeof href !== "string") continue;
        const link = root.ownerDocument.createElementNS(root.namespaceURI, "a");
        link.setAttribute("href", href);
        const text = root.ownerDocument.createElementNS(link.namespaceURI, "text");
        text.setAttribute("x", String(x + 8));
        text.setAttribute("y", String(y + height + extra + 18));
        text.setAttribute("text-decoration", "underline");
        text.setAttribute("fill", "var(--_fg)");
        text.setAttribute("font-size", "16");
        text.textContent = `${id} · ${label}`;
        menuWidth = Math.max(menuWidth, 16 + text.textContent.length * 12);
        link.append(text);
        root.append(link);
        extra += 26;
      }
    }
    root.setAttribute("width", String(menuWidth));
    root.setAttribute("viewBox", [x, y, menuWidth, height + extra].join(" "));
    root.setAttribute("height", String(height + extra));
  }
  return new XMLSerializer().serializeToString(root);
}

/** Best-effort human-readable message out of a mermaid failure. */
export function mermaidErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message !== "") return error.message;
  return String(error);
}

/**
 * Parses a rendered SVG string into an element (owned by its own XML
 * document — adopt it with `importNode` before mounting). Returns null when
 * the markup is not well-formed SVG. Used instead of innerHTML: the SVG must
 * never be handed to an HTML parsing context.
 */
export function parseSvgElement(svg: string): Element | null {
  // Keep the HTML fallback for legacy SVG containing named entities.
  let root = parseXmlSvg(svg);
  if (root == null) root = parseHtmlSvg(svg);
  if (root == null) return null;
  for (const script of Array.from(root.querySelectorAll("script,foreignObject,image"))) {
    script.remove();
  }
  for (const el of [root, ...Array.from(root.querySelectorAll("*"))]) {
    for (const attr of Array.from(el.attributes)) {
      const name = attr.name.toLowerCase();
      const value = attr.value.trim().toLowerCase();
      const isHandler = name.startsWith("on");
      const isJsUrl =
        (name === "href" || name === "xlink:href") &&
        value.startsWith("javascript:");
      if (isHandler || isJsUrl) el.removeAttribute(attr.name);
    }
  }
  return root;
}

function parseXmlSvg(svg: string): Element | null {
  const parsed = new DOMParser().parseFromString(svg, "image/svg+xml");
  if (parsed.querySelector("parsererror") != null) return null;
  const root = parsed.documentElement;
  if (root == null || root.nodeName.toLowerCase() !== "svg") return null;
  return root;
}

function parseHtmlSvg(svg: string): Element | null {
  const parsed = new DOMParser().parseFromString(svg, "text/html");
  return parsed.querySelector("svg");
}
