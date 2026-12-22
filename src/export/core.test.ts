import { describe, expect, it, vi } from "vitest";
import { exportDocument } from "./core";
import { exportNoteAsWebsite } from "./exportWebsite";
import { TFile } from "../__mocks__/obsidian";
import { extractNoteTitle } from "../storage/fileNaming";
import { FIXTURES } from "../../tests/fixtures";

const created = 1700000000000;
const modified = 1700000001000;
const input = { title: "Example", created: new Date(created).toISOString(), modified: new Date(modified).toISOString(), pages: [{ document: FIXTURES.rich, order: 0, title: "Example" }] };

describe("portable export", () => {
  it("derives notebook navigation from openable pages and respects explicit overrides", async () => {
    const cover = input.pages[0];
    const page = { ...cover, order: 1 };
    const navigation = async (pages: typeof input.pages, showContents?: boolean) => {
      const { html } = await exportDocument({ ...input, pages, foldPages: true, showContents }, { resolveImage: () => null });
      return html.includes('class="toc-toggle"');
    };
    expect(await navigation([cover])).toBe(false);
    expect(await navigation([cover], true)).toBe(true);
    expect(await navigation([cover, page], false)).toBe(false);
    expect(await navigation([cover, page])).toBe(true);
    expect(await navigation([Object.assign({}, cover, { openable: false }), page])).toBe(true);
    expect(await navigation([cover, Object.assign({}, page, { openable: false })])).toBe(false);
  });

  it("matches the existing note export for the shared rich fixture", async () => {
    const writes = new Map<string, string>();
    const app = { vault: { createFolder: vi.fn(async () => {}), getAbstractFileByPath: () => null, adapter: { write: async (path: string, value: string) => { writes.set(path, value); }, writeBinary: async () => {}, readBinary: async () => new ArrayBuffer(0) } } };
    const file = new TFile("Example.note");
    file.stat = { ctime: created, mtime: modified, size: 1 };
    const title = extractNoteTitle(FIXTURES.rich) || "Example";
    const existing = await exportNoteAsWebsite(app as never, file, FIXTURES.rich, "export");
    const result = await exportDocument({ ...input, title }, { resolveImage: () => null });
    expect(result.html).toBe(writes.get(`${existing.folder}/index.html`));
    expect(result.missingImages).toEqual(existing.missingImages);
    expect(result.removedAttachments).toBe(existing.removedAttachments);
  });
  it("preserves source and adds a trusted script only for a diagram", async () => {
    const doc = { type: "noteDoc", content: [{ type: "paragraph", content: [{ type: "text", text: "Hello" }] }, { type: "mermaid", attrs: { code: "graph TD; A-->B" } }] };
    const result = await exportDocument({ ...input, pages: [{ document: doc, title: "A", order: 0 }] }, { resolveImage: () => null, preserveDiagramSource: true, trustedDiagramScript: "window.diagramTest = true;" });
    expect(result.html).toContain("graph TD; A--&gt;B");
    expect(result.html).toContain("window.diagramTest = true;");
    expect(result.droppedDiagrams).toBe(0);
    const noDiagram = await exportDocument(input, { resolveImage: () => null, preserveDiagramSource: true, trustedDiagramScript: "window.diagramTest = true;" });
    expect(noDiagram.html).not.toContain("window.diagramTest = true;");
  });
});

describe("portable export resources", () => {
  it("deduplicates resources across pages and reports missing references", async () => {
    const image = (id: string) => ({ type: "image", attrs: { data: { id, filename: "pic.png" } } });
    const doc = { type: "noteDoc", content: [image("available"), image("missing")] };
    const result = await exportDocument({ ...input, pages: [{ document: doc, order: 0, title: "First" }, { document: doc, order: 1, title: "Second" }] }, { resolveImage: (id) => id === "available" ? "safe.png" : null });
    expect(result.images).toEqual(["available"]);
    expect(result.missingImages).toEqual(["missing"]);
    expect(result.html.match(/src="images\/safe.png"/g)?.length).toBe(2);
  });
  it("sanitizes sections before inserting the trusted template", async () => {
    const sanitizer = vi.fn(() => "<p>clean</p>");
    const result = await exportDocument(input, { resolveImage: () => null, sanitizeSection: sanitizer });
    expect(sanitizer).toHaveBeenCalledOnce();
    expect(result.html).toContain("<p>clean</p>");
    expect(result.html).toContain("<script>");
  });
});

describe("portable diagram handling", () => {
  const doc = { type: "noteDoc", content: [{ type: "mermaid", attrs: { code: "graph TD" } }] };
  it("keeps successful diagram names unique across pages when rendering fails", async () => {
    const renderDiagram = vi.fn().mockResolvedValueOnce('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 2 2"></svg>').mockResolvedValueOnce(null).mockResolvedValueOnce('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 2 2"></svg>');
    const pages = [0, 1, 2].map((order) => ({ document: doc, order, title: String(order) }));
    const result = await exportDocument({ ...input, pages }, { resolveImage: () => null, renderDiagram });
    expect(result.diagrams.map((diagram) => diagram.name)).toEqual(["diagram-1.svg", "diagram-2.svg"]);
    expect(result.droppedDiagrams).toBe(1);
  });
  it("rejects script closing tags in the trusted bundle", async () => {
    await expect(exportDocument({ ...input, pages: [{ document: doc, order: 0, title: "" }] }, { resolveImage: () => null, preserveDiagramSource: true, trustedDiagramScript: 'const x = "</script>";' })).rejects.toThrow("closing script tag");
  });
});

describe("built-in Mermaid runtime", () => {
  it("includes the fixed runtime only when a source diagram is present", async () => {
    const plain = await exportDocument(input, { resolveImage: () => null });
    expect(plain.html).not.toContain("@license DOMPurify");
    expect(plain.html).not.toContain("cdn.jsdelivr.net/npm/mermaid");
    const doc = { type: "noteDoc", content: [{ type: "mermaid", attrs: { code: 'graph TD\n A["</pre><script>alert(1)</script>"]-->B', align: "center" } }] };
    const result = await exportDocument({ ...input, pages: [{ document: doc, order: 0, title: "" }] }, { resolveImage: () => null });
    expect(result.html).toContain('@license DOMPurify');
    expect(result.html).toContain('<script src="https://cdn.jsdelivr.net/npm/mermaid@12.4.0/dist/mermaid.min.js" integrity="sha384-');
    expect(result.html).toContain('crossorigin="anonymous"');
    expect(result.html.length).toBeLessThan(150_000);
    expect(result.html).toContain('class="mermaid-source" data-align="center"');
    expect(result.html).toContain('var svg = img ? null : fig.querySelector("svg")');
    expect(result.html).toContain('&lt;/pre&gt;&lt;script&gt;');
    expect(result.html).not.toContain('<script>alert(1)</script>');
  });

  it("ships the viewer on Mermaid-only pages before their source is rendered", async () => {
    const doc = { type: "noteDoc", content: [{ type: "mermaid", attrs: { code: "graph TD; A-->B" } }] };
    const result = await exportDocument({ ...input, pages: [{ document: doc, order: 0, title: "Diagram" }] }, { resolveImage: () => null, preserveDiagramSource: true });
    expect(result.html).toContain("class=\"mermaid-source\"");
    expect(result.html).toContain("function figureFrom(target)");
    expect(result.html).toContain("fig.querySelector(\"img, svg\")");
  });
});

it("falls back to the captured palette when a theme file disappears", async () => {
  const { captureAppearance } = await import("./appearance");
  const readBinary = vi.fn().mockRejectedValue(new Error("missing"));
  const host = { customCss: { theme: "Unavailable" }, vault: { configDir: ".obsidian", adapter: { readBinary } } };
  expect(await captureAppearance(host as never)).toEqual({ palette: "light", theme: null, themeUnavailable: true });
  host.customCss.theme = "../outside";
  expect((await captureAppearance(host as never)).theme).toBeNull();
  expect(readBinary).toHaveBeenCalledTimes(1);
});
