import { describe, expect, it } from "vitest";
import {
  NODE_RENDERER_INPUT_CONTRACT,
  NODE_RENDERER_OUTPUT_CONTRACT,
  renderNodeExport,
  UnsupportedNodeError,
  type NodeRendererInput,
} from "./nodeRenderer";

const PNG_1PX =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

function input(overrides: Partial<NodeRendererInput> = {}): NodeRendererInput {
  return {
    contract: NODE_RENDERER_INPUT_CONTRACT,
    title: "Test site",
    created: "2026-11-30T00:00:00.000Z",
    modified: "2026-11-30T00:00:00.000Z",
    pages: [
      {
        order: 0,
        title: "First",
        document: {
          type: "noteDoc",
          content: [
            { type: "noteTitle", content: [{ type: "text", text: "First" }] },
            { type: "paragraph", content: [{ type: "text", text: "Hello " }, { type: "text", marks: [{ type: "bold" }], text: "world" }] },
          ],
        },
      },
    ],
    ...overrides,
  };
}

async function render(overrides: Partial<NodeRendererInput> = {}) {
  return renderNodeExport(input(overrides));
}

function fileByName(result: Awaited<ReturnType<typeof renderNodeExport>>, name: string) {
  return result.files.find((file) => file.name === name);
}

describe("node renderer contract", () => {
  it("rejects a wrong input contract before doing any work", async () => {
    await expect(render({ contract: "inscriptum.node-renderer/input@9" })).rejects.toThrow(/contract mismatch/i);
  });

  it("produces the versioned output contract with html, stylesheet and stats", async () => {
    const result = await render();
    expect(result.contract).toBe(NODE_RENDERER_OUTPUT_CONTRACT);
    expect(result.stats).toEqual({ pages: 1, skippedPages: 0, imageFiles: 0, missingImages: 0, removedAttachments: 0 });
    const html = fileByName(result, "index.html");
    const css = fileByName(result, "main.css");
    expect(html?.mime).toContain("text/html");
    expect(css?.mime).toContain("text/css");
    expect(atob(css!.data)).toContain("font-face");
    expect(result.html).toContain("<article");
  });

  it("escapes hostile metadata before it reaches the trusted template", async () => {
    const result = await render({
      title: 'Evil "<script>alert(1)</script>" site',
    });
    expect(result.html).toContain("<title>");
    expect(result.html).not.toContain("<script>alert(1)</script>");
  });

  it("restores the ambient browser globals after rendering", async () => {
    const before = { window: globalThis.window, document: globalThis.document, parser: globalThis.DOMParser };
    await render();
    expect(globalThis.window).toBe(before.window);
    expect(globalThis.document).toBe(before.document);
    expect(globalThis.DOMParser).toBe(before.parser);
  });
});

describe("node renderer content", () => {
  it("renders the distinct title and plain document roots", async () => {
    const result = await render({ images: [{ id: "media/shot.png", data: PNG_1PX }], pages: [
      { order: 0, title: "Cover", document: { type: "titleDoc", content: [
        { type: "noteTitle", content: [{ type: "text", text: "Cover" }] },
        { type: "paragraph", content: [{ type: "text", text: "Title content" }] },
      ] } },
      { order: 1, title: "Page", document: { type: "plainDoc", content: [
        { type: "paragraph", content: [{ type: "text", text: "Plain content" }] },
        { type: "image", attrs: { data: { id: "media/shot.png", filename: "shot.png" } } },
      ] } },
    ] });
    expect(result.html).toContain("Title content");
    expect(result.html).toContain("Plain content");
    expect(result.stats.imageFiles).toBe(1);
  });
  it("renders tables, code blocks, links, images and notepad navigation", async () => {
    const result = await render({
      options: { showContents: true },
      images: [{ id: "media/shot.png", data: PNG_1PX }],
      pages: [
        {
          order: 0,
          title: "Cover",
          document: {
            type: "noteDoc",
            content: [
              { type: "noteTitle", content: [{ type: "text", text: "Cover" }] },
              {
                type: "table",
                attrs: { data: { rowsCount: 1, colsCount: 2 } },
                content: [
                  { type: "tableRow", content: [
                    { type: "tableHeader", content: [{ type: "paragraph", content: [{ type: "text", text: "A" }] }] },
                    { type: "tableHeader", content: [{ type: "paragraph", content: [{ type: "text", text: "B" }] }] },
                  ] },
                ],
              },
            ],
          },
        },
        {
          order: 1,
          title: "Body",
          document: {
            type: "noteDoc",
            content: [
              { type: "noteTitle", content: [{ type: "text", text: "Body" }] },
              { type: "paragraph", content: [{ type: "text", marks: [{ type: "link", attrs: { href: "https://example.com" } }], text: "site" }] },
              { type: "image", attrs: { data: { id: "media/shot.png", filename: "shot.png" } } },
            ],
          },
        },
      ],
    });
    expect(result.html).toContain("<table");
    expect(result.html).toContain('href="https://example.com"');
    expect(result.html).toContain('src="images/shot.png"');
    // notepad navigation drawer ships with showContents
    expect(result.html).toContain("toc-drawer");
    // the trusted template scripts are present and intact
    expect(result.html).toContain("function figureFrom");
    const image = fileByName(result, "images/shot.png");
    expect(image?.data).toBe(PNG_1PX);
    expect(image?.mime).toBe("image/png");
  });

  it("keeps mermaid sources and ships the pinned CDN runner, never Node-rendered Mermaid", async () => {
    const result = await render({
      pages: [{
        order: 0,
        title: "Diagram",
        document: { type: "noteDoc", content: [
          { type: "noteTitle", content: [{ type: "text", text: "Diagram" }] },
          { type: "mermaid", attrs: { code: "graph TD; A-->B" } },
        ] },
      }],
    });
    expect(result.html).toContain('class="mermaid-source"');
    expect(result.html).toContain("cdn.jsdelivr.net/npm/mermaid@12.4.0");
    expect(result.html).toContain("integrity=");
    expect(result.html).toContain("scrubStyleCss");
  });
});

describe("node renderer fail-closed policy", () => {
  it("stops the whole export on an unsupported node type, with page context", async () => {
    await expect(render({
      pages: [{
        order: 2,
        title: "Exotic",
        document: { type: "noteDoc", content: [
          { type: "noteTitle", content: [{ type: "text", text: "Exotic" }] },
          { type: "not-a-real-node" },
        ] },
      }],
    })).rejects.toThrow(UnsupportedNodeError);
    await expect(render({
      pages: [{
        order: 2,
        title: "Exotic",
        document: { type: "noteDoc", content: [{ type: "not-a-real-node" }] },
      }],
    })).rejects.toThrow(/page 3 \("Exotic"\)/);
  });

  it("reports a missing image as a warning and continues without silent loss", async () => {
    const result = await render({
      pages: [{
        order: 0,
        title: "Body",
        document: { type: "noteDoc", content: [
          { type: "noteTitle", content: [{ type: "text", text: "Body" }] },
          { type: "image", attrs: { data: { id: "media/gone.png", filename: "gone.png" } } },
        ] },
      }],
    });
    expect(result.stats.missingImages).toBe(1);
    expect(result.warnings).toEqual([
      expect.objectContaining({ code: "image-missing", id: "media/gone.png" }),
    ]);
    expect(result.html).not.toContain("media/gone.png");
    expect(result.files.find((file) => file.name.startsWith("images/"))).toBeUndefined();
  });

  it("never publishes payload files that are not image extensions", async () => {
    const result = await render({
      images: [{ id: "secret.note", data: PNG_1PX }],
      pages: [{
        order: 0,
        title: "Body",
        document: { type: "noteDoc", content: [
          { type: "noteTitle", content: [{ type: "text", text: "Body" }] },
          { type: "image", attrs: { data: { id: "secret.note", filename: "secret" } } },
        ] },
      }],
    });
    expect(result.files.find((file) => file.name.startsWith("images/"))).toBeUndefined();
    expect(result.warnings.some((warning) => warning.code === "image-missing" && warning.id === "secret.note")).toBe(true);
  });
});

describe("node renderer sanitization", () => {
  it("strips javascript links, inline scripts and event handlers from user content", async () => {
    const result = await render({
      pages: [{
        order: 0,
        title: "Attack",
        document: { type: "noteDoc", content: [
          { type: "noteTitle", content: [{ type: "text", text: "Attack" }] },
          { type: "paragraph", content: [
            { type: "text", marks: [{ type: "link", attrs: { href: "javascript:alert(1)" } }], text: "bad link" },
            { type: "text", text: " tail <script>alert(2)</script>" },
          ] },
        ] },
      }],
    });
    expect(result.html).not.toContain("javascript:");
    expect(result.html).not.toContain("<script>alert(2)</script>");
    // the text survives as escaped content, the tag does not
    expect(result.html).toContain("tail");
  });

  it("sanitizes user SVG payloads: active content and external references removed", async () => {
    const dirty = Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><script>alert(1)</script><a xlink:href="https://evil.example"><rect width="10" height="10" fill="#ff0000"/></a><use href="https://evil.example/x.svg#y"/></svg>`,
      "utf8",
    ).toString("base64");
    const result = await render({
      images: [{ id: "media/dirty.svg", data: dirty }],
      pages: [{
        order: 0,
        title: "Svg",
        document: { type: "noteDoc", content: [
          { type: "noteTitle", content: [{ type: "text", text: "Svg" }] },
          { type: "image", attrs: { data: { id: "media/dirty.svg", filename: "dirty" } } },
        ] },
      }],
    });
    const file = fileByName(result, "images/dirty.svg");
    expect(file?.sanitized).toBe(true);
    const svg = atob(file!.data);
    expect(svg).toContain("<svg");
    expect(svg).toContain("rect");
    expect(svg).not.toContain("<script");
    expect(svg).not.toContain("evil.example");
    expect(result.warnings.some((warning) => warning.code === "svg-unsafe")).toBe(false);
  });

  it("scrubs style-element text and root svg attributes of user SVG", async () => {
    const dirty = Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10" style="background-image:image-set('https://evil.example/bg' 1x);fill:#123" filter="url(https://evil.example/f)"><style>@import url(https://evil.example/x.css);rect{background-image:image-set('https://evil.example/g' 1x);fill:#0f0}</style><rect width="10" height="10"/></svg>`,
      "utf8",
    ).toString("base64");
    const result = await render({
      images: [{ id: "media/styled.svg", data: dirty }],
      pages: [{
        order: 0,
        title: "Svg",
        document: { type: "noteDoc", content: [
          { type: "noteTitle", content: [{ type: "text", text: "Svg" }] },
          { type: "image", attrs: { data: { id: "media/styled.svg", filename: "styled" } } },
        ] },
      }],
    });
    const file = fileByName(result, "images/styled.svg");
    const svg = atob(file!.data);
    expect(svg).not.toContain("evil.example");
    expect(svg).not.toContain("@import");
    expect(svg).not.toContain("url(");
    // the harmless declaration survives the scrub
    expect(svg).toContain("rgb(0, 255, 0)");
    expect(svg).toContain("rgb(17, 34, 51)");
  });

  it("reports removed attachments in the stats instead of dropping them silently", async () => {
    const result = await render({
      pages: [{
        order: 0,
        title: "Files",
        document: { type: "noteDoc", content: [
          { type: "noteTitle", content: [{ type: "text", text: "Files" }] },
          { type: "attachment", attrs: { data: { id: "docs/report.pdf", size: 10 } } },
        ] },
      }],
    });
    expect(result.stats.removedAttachments).toBe(1);
    expect(result.html).not.toContain("docs/report.pdf");
  });

  it("derives the served mime from the extension only", async () => {
    const result = await render({ images: [{ id: "media/pic.png", data: PNG_1PX }] });
    expect(result.files.find((file) => file.name === "images/pic.png")?.mime).toBe("image/png");
  });

  it("drops a non-SVG payload instead of publishing it as a safe image", async () => {
    const notSvg = Buffer.from("<html><body>not an svg</body></html>", "utf8").toString("base64");
    const result = await render({
      images: [{ id: "media/fake.svg", data: notSvg }],
      pages: [{
        order: 0,
        title: "Svg",
        document: { type: "noteDoc", content: [
          { type: "noteTitle", content: [{ type: "text", text: "Svg" }] },
          { type: "image", attrs: { data: { id: "media/fake.svg", filename: "fake" } } },
        ] },
      }],
    });
    expect(result.files.find((file) => file.name.startsWith("images/"))).toBeUndefined();
    expect(result.warnings).toEqual([
      expect.objectContaining({ code: "svg-unsafe", id: "media/fake.svg" }),
    ]);
  });

  it("keeps internal marker references when sanitizing user SVG", async () => {
    const withMarker = Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><defs><marker id="arrow"><path d="M0,0"/></marker></defs><path marker-end="url(#arrow)" d="M0,5 L10,5"/></svg>`,
      "utf8",
    ).toString("base64");
    const result = await render({ images: [{ id: "media/markers.svg", data: withMarker }] });
    const file = fileByName(result, "images/markers.svg");
    const svg = atob(file!.data);
    expect(svg).toContain('marker-end="url(#arrow)"');
    expect(svg).not.toContain("script");
  });
});

it("keeps vault themes out of server output even with extra input keys", async () => {
  const result = await renderNodeExport({ ...input(), ...{ appearance: { palette: "dark", theme: "unexpected" } } });
  expect(result.html).toContain('<body class="theme-light">');
  expect(result.html).not.toContain("theme.css");
  expect(fileByName(result, "theme.css")).toBeUndefined();
});
