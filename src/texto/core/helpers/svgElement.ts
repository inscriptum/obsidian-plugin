const SVG_NS = "http://www.w3.org/2000/svg";

/** Also works in detached documents and the Node renderer without Obsidian helpers. */
export function svgElement<K extends keyof SVGElementTagNameMap>(
  doc: Pick<Document, "createElementNS">,
  tag: K,
  attrs: Record<string, string>,
): SVGElementTagNameMap[K] {
  const node = doc.createElementNS(SVG_NS, tag);
  for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, value);
  return node;
}
