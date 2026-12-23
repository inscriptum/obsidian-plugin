import { isNode, parseDocument } from "yaml";

type Column = { id: string; items: readonly unknown[] };

/** Read only the Inscriptum extension. Keep the original source for editing and export. */
export function progressOptions(code: string): unknown {
  const header = /^\s*---\s*\r?\n([\s\S]*?)\r?\n---[ \t]*\r?\n\s*kanban\b/.exec(code);
  if (!header || !header[1].includes("inscriptum")) return undefined;
  const doc = parseDocument(header[1]);
  if (doc.errors.length) return null;
  const key = ["inscriptum", "progress"];
  if (!doc.hasIn(key)) return undefined;
  try {
    const node = doc.getIn(key, true);
    return isNode(node) ? node.toJS(doc, { maxAliasCount: 0 }) : null;
  } catch {
    return null;
  }
}

// Also embedded in the offline runner. Keep these functions self-contained.
export function boardSource(code: string, options: unknown): string {
  if (options !== null) return code;
  // A malformed extension must not hide a valid board or remove ticketBaseUrl.
  return code.replace(/^inscriptum:[^\n]*(?:\n[ \t]+[^\n]*)*/m, "");
}

export function boardProgress(columns: Column[], options: unknown) {
  if (options === undefined) return;
  const invalid = { warning: "Check progress: use column ID lists" };
  if (!options || typeof options !== "object" || !("done" in options)) return invalid;
  const done = options.done;
  const exclude = "exclude" in options ? options.exclude : [];
  if (!Array.isArray(done) || !done.length || !Array.isArray(exclude)) return invalid;
  const ids = new Set(columns.map(column => column.id));
  const finished = new Set<unknown>(done);
  const skipped = new Set<unknown>(exclude);
  for (const id of [...finished, ...skipped]) {
    if (typeof id !== "string" || !id) return invalid;
    if (!ids.has(id)) return { warning: "Unknown progress column: " + id };
    if (finished.has(id) && skipped.has(id)) return { warning: "Done and excluded: " + id };
  }
  let completed = 0;
  let total = 0;
  for (const column of columns) {
    if (!skipped.has(column.id)) total += column.items.length;
    if (finished.has(column.id)) completed += column.items.length;
  }
  return { completed, total, percent: total ? Math.round(1000 * completed / total) / 10 : null };
}

export function drawProgress(svg: Element, result: ReturnType<typeof boardProgress>) {
  if (!result) return;
  const [x, y, w, h] = (svg.getAttribute("viewBox") ?? "").split(/\s+/).map(Number);
  const warning = "warning" in result;
  const label = warning ? result.warning : result.completed + "/" + result.total +
    (result.percent == null ? "" : " · " + result.percent + "%");
  const width = Math.max(w, 220);
  const extra = 54;
  svg.setAttribute("viewBox", [x, y - extra, width, h + extra].join(" "));
  svg.setAttribute("width", String(width));
  svg.setAttribute("height", String(h + extra));
  const group = svg.ownerDocument.createElementNS(svg.namespaceURI, "g");
  group.setAttribute("class", "inscriptum-progress");
  group.setAttribute("transform", "translate(" + (x + 8) + " " + (y - extra) + ")");
  const text = svg.ownerDocument.createElementNS(svg.namespaceURI, "text");
  text.setAttribute("y", "24");
  text.setAttribute("fill", "var(--_fg)");
  text.setAttribute("font-weight", "bold");
  text.setAttribute("font-size", warning ? "13" : "16");
  text.textContent = label;
  if (warning && label.length * 8 > width - 16) {
    text.setAttribute("textLength", String(width - 16));
    text.setAttribute("lengthAdjust", "spacingAndGlyphs");
  }
  group.append(text);
  if (!warning) {
    for (const [fraction, fill] of [[1, "var(--_a)"], [result.total ? result.completed / result.total : 0, "var(--_c)"]] as const) {
      const bar = svg.ownerDocument.createElementNS(svg.namespaceURI, "rect");
      bar.setAttribute("y", "34");
      bar.setAttribute("height", "8");
      bar.setAttribute("rx", "4");
      bar.setAttribute("width", String((width - 16) * fraction));
      bar.setAttribute("fill", fill);
      group.append(bar);
    }
  }
  svg.append(group);
}

// Pele 1.13 omits Medium entirely. Distinguish it from an unset priority
// without changing the stored card or adding a second marker on upgrades.
export function markMediumPriority(svg: Element, columns: { items: { priority?: string }[] }[]) {
  const items = columns.flatMap(column => column.items);
  if (!items.some(item => item.priority === "Medium")) return;
  svg.querySelectorAll(".pele-card").forEach((card, i) => {
    if (items[i]?.priority !== "Medium" || card.querySelector(".pele-priority")) return;
    const height = Number(card.querySelector("rect")?.getAttribute("height"));
    if (!(height > 10)) return;
    const line = svg.ownerDocument.createElementNS(svg.namespaceURI, "path");
    line.setAttribute("class", "pele-priority");
    line.setAttribute("d", "M2.5,5V" + (height - 5));
    line.setAttribute("stroke", "var(--_c)");
    line.setAttribute("stroke-width", "3");
    line.setAttribute("stroke-linecap", "round");
    card.append(line);
  });
}
