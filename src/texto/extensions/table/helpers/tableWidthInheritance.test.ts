import { describe, expect, it } from "vitest";
import { Schema } from "prosemirror-model";
import { EditorState } from "prosemirror-state";
import { tableEditing, tableNodes } from "prosemirror-tables";

const schema = new Schema({ nodes: {
  doc: { content: "table" }, text: { group: "inline" }, paragraph: { content: "text*" },
  ...tableNodes({ tableGroup: "block", cellContent: "paragraph+", cellAttributes: {} }),
} });
const cell = (width: number[] | null, colspan = 1) => schema.nodes.table_cell.create({ colspan, colwidth: width }, schema.nodes.paragraph.create());
const row = (...cells: ReturnType<typeof cell>[]) => schema.nodes.table_row.create(null, cells);

describe("tableEditing column widths", () => {
  it("fills missing widths from an existing merged row, leaving unspecified widths unset", () => {
    const table = schema.nodes.table.create(null, [
      row(cell([159, 216], 2), cell(null)),
      row(cell(null), cell(null), cell(null)),
    ]);
    const state = EditorState.create({ doc: schema.nodes.doc.create(null, table), plugins: [tableEditing()] });
    const updated = state.apply(state.tr.insertText("x", 4)).doc.firstChild!;
    expect(Array.from({ length: 3 }, (_, i) => updated.child(1).child(i).attrs.colwidth)).toEqual([[159], [216], null]);
  });
});
