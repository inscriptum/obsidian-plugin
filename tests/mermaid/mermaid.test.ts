import { describe, expect, it } from "vitest";
import { DOMParser as PMDOMParser, DOMSerializer } from "prosemirror-model";

import { buildSchema } from "../helpers/buildSchema";
import { roundTrip } from "../helpers/roundTrip";
import { getProfileSchema } from "../../src/texto/editorSchemas";
import {
  DEFAULT_MERMAID_SOURCE,
  addCommands,
} from "../../src/texto/extensions/mermaid/commands";
import { HTML_TAG } from "../../src/texto/extensions/mermaid/mermaid";
import { parseSvgElement, renderMermaid } from "../../src/texto/extensions/mermaid/mermaidApi";

const DOC_WITH_MERMAID = {
  type: "noteDoc",
  content: [
    { type: "noteTitle", content: [{ type: "text", text: "Title" }] },
    { type: "paragraph", content: [{ type: "text", text: "before" }] },
    { type: "mermaid", attrs: { code: "flowchart TD\n  A-->B" } },
    { type: "paragraph", content: [{ type: "text", text: "after" }] },
  ],
};

describe("mermaid node", () => {
  const schema = buildSchema();

  it("exists in the schema as an atom block", () => {
    const nodeType = schema.nodes["mermaid"];
    expect(nodeType).toBeDefined();
    expect(nodeType?.isAtom).toBe(true);
    expect(nodeType?.isInGroup("block")).toBe(true);
  });

  it("admits the node as a top-level child in the note profile", () => {
    const doc = schema.nodeFromJSON(DOC_WITH_MERMAID);
    expect(() => doc.check()).not.toThrow();
  });

  it("admits the node in the title and plain profiles", () => {
    // The title profile (v3) admits property rows between title and content.
    const titleDoc = {
      ...DOC_WITH_MERMAID,
      type: "titleDoc",
      content: [
        DOC_WITH_MERMAID.content[0],
        {
          type: "noteProperty",
          attrs: { type: "text" },
          content: [
            {
              type: "notePropertyName",
              content: [{ type: "text", text: "status" }],
            },
            { type: "notePropertyValue", content: [] },
          ],
        },
        ...DOC_WITH_MERMAID.content.slice(1),
      ],
    };
    const title = getProfileSchema("title").nodeFromJSON(titleDoc);
    expect(() => title.check()).not.toThrow();

    const plain = getProfileSchema("plain").nodeFromJSON({
      ...DOC_WITH_MERMAID,
      type: "plainDoc",
    });
    expect(() => plain.check()).not.toThrow();
  });

  it("round-trips the source through JSON (storage compat)", () => {
    const json = roundTrip(DOC_WITH_MERMAID);
    const mermaidNode = json.content?.find((n) => n.type === "mermaid");
    expect(mermaidNode?.attrs?.["code"]).toBe("flowchart TD\n  A-->B");
  });

  it("parses back from its static HTML tag (clipboard compat)", () => {
    const el = document.createElement(HTML_TAG);
    el.dataset["code"] = "graph TD\n  A-->B";
    // The parser reads the CONTENT of the given node (as the clipboard does),
    // so the serialized block arrives wrapped. The noteDoc context needs its
    // required noteTitle before any block in the note profile, hence the h1.
    const wrapper = document.createElement("div");
    wrapper.appendChild(document.createElement("h1"));
    wrapper.appendChild(el);
    const doc = PMDOMParser.fromSchema(schema).parse(wrapper);
    let found: { code: unknown } | null = null;
    doc.descendants((n) => {
      if (n.type.name === "mermaid") {
        found = { code: n.attrs["code"] };
        return false;
      }
      return true;
    });
    expect(found).toEqual({ code: "graph TD\n  A-->B" });
  });

  it("serializes to the static HTML tag with data-code", () => {
    const node = schema.nodes["mermaid"].create({
      code: DEFAULT_MERMAID_SOURCE,
    });
    const dom = DOMSerializer.fromSchema(schema).serializeNode(node);
    const el =
      (dom as HTMLElement).querySelector?.(HTML_TAG) ?? (dom as HTMLElement);
    expect(el.tagName.toLowerCase()).toBe(HTML_TAG);
    expect(el.getAttribute("data-code")).toBe(DEFAULT_MERMAID_SOURCE);
  });

  it("defaults to an empty source and left align", () => {
    const node = schema.nodes["mermaid"].create();
    expect(node.attrs["code"]).toBe("");
    expect(node.attrs["align"]).toBe("left");
  });

  it("parses data-align from its static HTML tag", () => {
    const wrapper = document.createElement("div");
    wrapper.appendChild(document.createElement("h1"));
    const el = document.createElement(HTML_TAG);
    el.dataset["code"] = "graph TD";
    el.dataset["align"] = "center";
    wrapper.appendChild(el);
    const doc = PMDOMParser.fromSchema(schema).parse(wrapper);
    let align: unknown = null;
    doc.descendants((n) => {
      if (n.type.name === "mermaid") {
        align = n.attrs["align"];
        return false;
      }
      return true;
    });
    expect(align).toBe("center");
  });

  it("parseSvgElement accepts well-formed SVG and rejects everything else", () => {
    const ok = parseSvgElement(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 2 2"><path d="M0 0"/></svg>',
    );
    expect(ok?.nodeName.toLowerCase()).toBe("svg");
    expect(parseSvgElement("<div>not svg</div>")).toBeNull();
    expect(parseSvgElement("<<definitely not xml")).toBeNull();
  });

  it("parseSvgElement falls back to HTML parsing for XML-hostile entities", () => {
    // `&nbsp;` is not a valid XML entity (mermaid labels emit it) — the XML
    // parse fails; the HTML fallback must still produce the svg element.
    const hostile =
      '<svg xmlns="http://www.w3.org/2000/svg"><text>a&nbsp;b</text></svg>';
    const el = parseSvgElement(hostile);
    expect(el?.nodeName.toLowerCase()).toBe("svg");
    // active content is stripped in the fallback path too
    const dirty = parseSvgElement(
      '<svg xmlns="http://www.w3.org/2000/svg" onload="x()"><script>alert(1)</script><text>&nbsp;</text></svg>',
    );
    expect(dirty?.querySelector("script")).toBeNull();
    expect(dirty?.querySelector("[onload]")).toBeNull();
  });

  it("insertMermaid inserts a block with the example source", () => {
    // Command shape check without a full editor: the bound command builds
    // an insertContent step against this.name.
    const fakeThis = {
      name: "mermaid",
    } as unknown as ThisParameterType<typeof addCommands>;
    const command = addCommands.call(fakeThis).insertMermaid();
    const commandsMock = {
      insertContent: (json: unknown) => {
        expect(json).toEqual({
          type: "mermaid",
          attrs: { code: DEFAULT_MERMAID_SOURCE },
        });
        return true;
      },
    };
    expect(command({ commands: commandsMock } as never)).toBe(true);
  });
});

describe("Pele adapter", () => {
  it("recovers from invalid input and applies the current palette", async () => {
    const { parseMermaid, renderMermaid } = await import("../../src/texto/extensions/mermaid/mermaidApi");
    await expect(parseMermaid("flowchart TD\n A -->")).rejects.toThrow();
    const code = "flowchart TD\n A --> B";
    await expect(parseMermaid(code)).resolves.toBeUndefined();
    document.body.classList.add("theme-light");
    try {
      expect(await renderMermaid(code)).not.toContain("--pele-bg:#202124");
    } finally {
      document.body.classList.remove("theme-light");
    }
    expect(await renderMermaid(code)).toContain("--pele-bg:#202124");
  });

  it("keeps participant labels inert and rejects unsafe link schemes", async () => {
    const { renderMermaid } = await import("../../src/texto/extensions/mermaid/mermaidApi");
    const { prepareLinks } = await import("../../src/texto/extensions/mermaid/links");
    const links = prepareLinks("sequenceDiagram\n A->>B: Hi\n link A: View @ javascript:alert(1)\n link A: Docs @ https://example.org");
    const root = parseSvgElement(await renderMermaid(links.code))!;
    links.bind(root);
    expect(root.querySelectorAll("a[href]")).toHaveLength(1);
    expect(root.querySelector("a[href]")?.getAttribute("href")).toBe("https://example.org");
  });
});

it("renders TeX paths and ignores unsafe base-theme fills", async () => {
  const svg = parseSvgElement(await renderMermaid(`---
config:
  theme: base
  themeVariables:
    primaryColor: "url(https://invalid.example)"
    primaryTextColor: "#123456"
---
flowchart TD
 A["$$x^2$$"]-->B`))!;
  expect(svg.querySelector(".pele-math path")).toBeTruthy();
  expect(svg.textContent).not.toContain("x^2");
  expect(svg.querySelector(".pele-node")?.getAttribute("fill")).toBe("#123456");
  expect(svg.outerHTML).not.toContain("invalid.example");
});
