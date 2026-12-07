import { describe, expect, it } from "vitest";
import { Schema } from "prosemirror-model";
import { EditorState } from "prosemirror-state";
import { tableEditing, tableNodes, TableMap } from "prosemirror-tables";
import { normalizeColumnWidths } from "./normalizeColumnWidths";

const schema = new Schema({ nodes: {
  doc: { content: "table" }, text: { group: "inline" }, paragraph: { content: "text*" },
  ...tableNodes({ tableGroup: "block", cellContent: "paragraph+", cellAttributes: {} }),
} });
const cell = (width: number[] | null, colspan = 1) => schema.nodes.table_cell.create({ colspan, colwidth: width }, schema.nodes.paragraph.create());
const row = (...cells: ReturnType<typeof cell>[]) => schema.nodes.table_row.create(null, cells);
function run(rows: ReturnType<typeof row>[]) {
  const doc = schema.nodes.doc.create(null, schema.nodes.table.create(null, rows));
  const state = EditorState.create({ doc, plugins: [normalizeColumnWidths(), tableEditing()] });
  return state.apply(state.tr.insertText("x", 4)).doc.firstChild!;
}

describe("first row column widths", () => {
  it("preserves the first row when later rows contain conflicting defaults", () => {
    const table = run([row(cell([159]), cell([216])), row(cell([50]), cell([50])), row(cell([50]), cell([50])), row(cell([159]), cell([216]))]);
    for (let r = 0; r < table.childCount; r++) expect([table.child(r).child(0).attrs.colwidth, table.child(r).child(1).attrs.colwidth]).toEqual([[159], [216]]);
    expect(TableMap.get(table).problems).toBeNull();
  });
  it("handles colspan, absent widths and fallback values", () => {
    const table = run([row(cell([120, 0], 2)), row(cell([50]), cell([180]))]);
    expect(table.child(0).child(0).attrs.colwidth).toEqual([120, 180]);
    expect(table.child(1).child(0).attrs.colwidth).toEqual([120]);
    expect(table.child(1).child(1).attrs.colwidth).toEqual([180]);
  });
  it("fills missing first-row widths from a later explicit width", () => {
    const table = run([row(cell(null)), row(cell([180]))]);
    expect(table.child(0).child(0).attrs.colwidth).toEqual([180]);
    expect(table.child(1).child(0).attrs.colwidth).toEqual([180]);
  });
  it("leaves an unspecified column unset while fixing another column", () => {
    const table = run([row(cell([120]), cell(null)), row(cell([50]), cell(null))]);
    expect(table.child(0).child(0).attrs.colwidth).toEqual([120]);
    expect(table.child(1).child(0).attrs.colwidth).toEqual([120]);
    expect(table.child(0).child(1).attrs.colwidth).toBeNull();
    expect(table.child(1).child(1).attrs.colwidth).toBeNull();
  });
  it("keeps unspecified widths absent", () => {
    const table = run([row(cell(null)), row(cell(null))]);
    expect(table.child(0).child(0).attrs.colwidth).toBeNull();
    expect(table.child(1).child(0).attrs.colwidth).toBeNull();
  });
  it("keeps manually changed widths after reopening and further edits", () => {
    const normalized = run([row(cell([159]), cell([216])), row(cell([50]), cell([50]))]);
    let state = EditorState.create({ doc: schema.nodes.doc.create(null, normalized), plugins: [normalizeColumnWidths(), tableEditing()] });
    const table = state.doc.firstChild!;
    const map = TableMap.get(table);
    let resize = state.tr;
    for (const offset of [map.map[0], map.map[2]]) {
      const target = table.nodeAt(offset)!;
      resize = resize.setNodeMarkup(1 + offset, undefined, { ...target.attrs, colwidth: [240] });
    }
    state = state.apply(resize);
    const reopened = schema.nodeFromJSON(state.doc.toJSON());
    state = EditorState.create({ doc: reopened, plugins: [normalizeColumnWidths(), tableEditing()] });
    state = state.apply(state.tr.insertText("y", 4));
    expect(state.doc.firstChild!.child(0).child(0).attrs.colwidth).toEqual([240]);
    expect(state.doc.firstChild!.child(1).child(0).attrs.colwidth).toEqual([240]);
  });

});
