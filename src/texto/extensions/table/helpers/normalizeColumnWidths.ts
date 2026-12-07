import { Plugin } from "prosemirror-state";
import { TableMap } from "prosemirror-tables";

/** Keep the first row authoritative before tableEditing fixes table maps. */
export function normalizeColumnWidths() {
  return new Plugin({
    appendTransaction(transactions, _oldState, state) {
      if (!transactions.some((tr) => tr.docChanged)) return null;
      const tr = state.tr;
      state.doc.descendants((node, position) => {
        if (node.type.spec.tableRole !== "table") return;
        const map = TableMap.get(node);
        if (!map.problems?.some((problem) => problem.type === "colwidth mismatch")) return false;
        const widths: (number | undefined)[] = Array.from({ length: map.width }, (): number | undefined => undefined);
        // First available explicit width wins, starting with the first row.
        for (let row = 0; row < map.height; row++) {
          for (let col = 0; col < map.width; col++) {
            const offset = map.map[row * map.width + col];
            const cell = node.nodeAt(offset);
            if (!cell) continue;
            const rect = map.findCell(offset);
            const width = (cell.attrs.colwidth as number[] | null)?.[col - rect.left];
            if (widths[col] === undefined && typeof width === "number" && width > 0) widths[col] = width;
          }
        }
        const seen = new Set<number>();
        for (const offset of map.map) {
          if (seen.has(offset)) continue;
          seen.add(offset);
          const cell = node.nodeAt(offset);
          if (!cell) continue;
          const rect = map.findCell(offset);
          const desired = widths.slice(rect.left, rect.right).map((width) => width ?? 0);
          const current = cell.attrs.colwidth as number[] | null;
          const next = desired.some(Boolean) ? desired : null;
          if (JSON.stringify(current) !== JSON.stringify(next)) {
            tr.setNodeMarkup(position + 1 + offset, undefined, { ...cell.attrs, colwidth: next });
          }
        }
        return false;
      });
      return tr.docChanged ? tr : null;
    },
  });
}
