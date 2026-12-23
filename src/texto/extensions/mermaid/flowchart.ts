import { parseDocument } from "yaml";

export function flowchartColors(code: string) {
  const header = /^\s*---\s*\r?\n([\s\S]*?)\r?\n---[ \t]*\r?\n\s*(?:graph|flowchart)\b/.exec(code);
  if (!header) return;
  const doc = parseDocument(header[1]);
  if (doc.errors.length || doc.getIn(["config", "theme"]) !== "base") return;
  const read = (key: string) => {
    const value = doc.getIn(["config", "themeVariables", key]);
    return typeof value === "string" && /^(?:#(?:[a-f\d]{3,4}|[a-f\d]{6}|[a-f\d]{8})|[a-z]+)$/i.test(value)
      ? value : undefined;
  };
  const fill = read("primaryColor");
  const text = read("primaryTextColor");
  if (fill || text) return { fill, text };
}

// Embedded verbatim in the offline reader. Keep overrides local to nodes.
export function applyFlowchartColors(svg: Element, colors: ReturnType<typeof flowchartColors>) {
  if (!colors) return;
  for (const node of svg.querySelectorAll<SVGElement>(".pele-node")) {
    if (colors.fill) node.style.setProperty("--_s", colors.fill);
    if (colors.text) {
      node.setAttribute("fill", colors.text);
      node.style.color = colors.text;
    }
  }
}
