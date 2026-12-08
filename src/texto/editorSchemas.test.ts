import { describe, expect, it } from "vitest";
import {
  getProfileExtensions,
  getProfileSchema,
  EDITOR_PROFILES,
  type EditorProfileId,
} from "./editorSchemas";

/**
 * Schema-shape guard (spec 8.6.1): the canonical shape of every profile is
 * pinned here. A change to node/mark composition or content expressions
 * without raising UM_SCHEMA_VERSION is a breaking change shipped silently —
 * this test fails first. To change a profile's schema legitimately: bump
 * the version in umSchemas/umTypes, add the migration chain entry, then
 * update the snapshot strings below.
 */

const NOTE_NODES = [
  "attachment:null",
  "blockquote:block+",
  "bulletList:listItem+",
  "hardBreak:null",
  "heading:inline*",
  "hljsCodeBlock:(hljsCodeBlockRow | paragraph?)+",
  "hljsCodeBlockRow:inline*",
  "horizontalRule:null",
  "image:null",
  "listItem:paragraph block*",
  "mermaid:null",
  "noteDoc:noteTitle (block | attachment | image)+",
  "noteTitle:inline*",
  "orderedList:listItem+",
  "paragraph:inline*",
  "table:tableRow+",
  "tableCell:(block | image)+",
  "tableHeader:(block | image)+",
  "tableRow:(tableCell | tableHeader)*",
  "taskItem:paragraph block*",
  "taskList:taskItem+",
  "text:null",
  "wikiLink:null",
];

const TITLE_PROPERTY_NODES = [
  "noteProperty:notePropertyName notePropertyValue*",
  "notePropertyName:inline*",
  "notePropertyValue:inline*",
];

const MARKS = "bold,code,highlight,hljsMark,italic,link,strike,textStyle,underline";

/** The .um page families (title/plain) additionally carry the comment
 *  anchor mark (issue comments) — the .note profile never learns it, so
 *  HTML clipboard drops the anchor silently on paste into a .note. */
const PAGE_MARKS =
  "bold,code,comment,highlight,hljsMark,italic,link,strike,textStyle,underline";

function canonicalShape(profile: EditorProfileId): string {
  const schema = getProfileSchema(profile);
  const nodes = Object.entries(schema.nodes)
    .map(([name, type]) => `${name}:${type.spec.content ?? "null"}`)
    .sort();
  const marks = Object.keys(schema.marks).sort().join(",");
  const topName = schema.spec.topNode;
  if (topName !== EDITOR_PROFILES[profile].topNode) {
    return `top-node mismatch: profile says ${EDITOR_PROFILES[profile].topNode}, schema built ${topName}`;
  }
  return `top=${topName}\nnodes=${nodes.join(",")}\nmarks=${marks}`;
}

describe("editor profiles", () => {
  it("every profile builds a schema whose top node matches the spec", () => {
    for (const profile of Object.keys(EDITOR_PROFILES) as EditorProfileId[]) {
      const extensions = getProfileExtensions(profile);
      expect(extensions.length).toBeGreaterThan(0);
      const schema = getProfileSchema(profile);
      expect(schema.spec.topNode).toBe(EDITOR_PROFILES[profile].topNode);
    }
  });

  it("note profile (plain .note, unversioned) — title mandatory", () => {
    expect(canonicalShape("note")).toBe(
      `top=noteDoc\nnodes=${NOTE_NODES.join(",")}\nmarks=${MARKS}`,
    );
  });

  it("title profile (title-v5) — title, property rows, then content", () => {
    expect(canonicalShape("title")).toBe(
      `top=titleDoc\nnodes=${[
        ...NOTE_NODES.filter((n) => !n.startsWith("noteDoc:")),
        "titleDoc:noteTitle noteProperty* (block | attachment | image)+",
        ...TITLE_PROPERTY_NODES,
      ]
        .sort()
        .join(",")}\nmarks=${PAGE_MARKS}`,
    );
  });

  it("plain profile (plain-v4) — title optional (legacy pages parse)", () => {
    expect(canonicalShape("plain")).toBe(
      `top=plainDoc\nnodes=${[
        ...NOTE_NODES.filter((n) => !n.startsWith("noteDoc:")),
        "plainDoc:noteTitle? (block | attachment | image)+",
      ]
        .sort()
        .join(",")}\nmarks=${PAGE_MARKS}`,
    );
  });

  it("title and plain profiles differ only in the top-node expression", () => {
    const title = getProfileSchema("title");
    const plain = getProfileSchema("plain");
    const titleNodes = Object.keys(title.nodes).sort();
    const plainNodes = Object.keys(plain.nodes).sort();
    expect(plainNodes).toEqual(
      [...titleNodes.filter(
        (n) =>
          n !== "titleDoc" &&
          n !== "noteProperty" &&
          n !== "notePropertyName" &&
          n !== "notePropertyValue",
      ), "plainDoc"].sort(),
    );
    expect(title.nodes.titleDoc.spec.content).not.toBe(
      plain.nodes.plainDoc.spec.content,
    );
  });
});
