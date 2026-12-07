import { DOMParser, DOMSerializer } from "prosemirror-model";
import { describe, expect, it } from "vitest";
import { buildSchema } from "../../../../../tests/helpers/buildSchema";

const schema = buildSchema();
describe("optional table cell width", () => {
  it.each(["tableCell", "tableHeader"])("does not default or render a width for %s", (type) => {
    const cell = schema.nodes[type].create(null, schema.nodes.paragraph.create());
    expect(cell.attrs.colwidth).toBeNull();
    const dom = DOMSerializer.fromSchema(schema).serializeNode(cell) as HTMLElement;
    expect(dom.hasAttribute("data-colwidth")).toBe(false);
  });
  it("parses all widths of a spanning HTML cell", () => {
    const container = new window.DOMParser().parseFromString('<table><tbody><tr><td colspan="2" data-colwidth="120,180"><p>text</p></td></tr></tbody></table>', "text/html").body;
    const doc = DOMParser.fromSchema(schema).parseSlice(container).content;
    let width: unknown;
    doc.descendants((node) => { if (node.type.name === "tableCell") width = node.attrs.colwidth; });
    expect(width).toEqual([120, 180]);
  });
});
