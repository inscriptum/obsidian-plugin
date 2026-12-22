import { describe, expect, it } from "vitest";

import { titleToSlug } from "../../src/export/slug";
import { escapeDescription, extractPreview } from "../../src/export/preview";
import { imageBaseName } from "../../src/export/siteFiles";
import { postProcessForExport } from "../../src/export/postprocess";
import { buildPageHtml } from "../../src/export/template";
import { getExportExtensions } from "../../src/export/extensions";
import { createExportNameAllocator } from "../../src/export/siteFiles";
import { createImageNameResolver, exportNoteAsWebsite } from "../../src/export/exportWebsite";
import { TFile } from "../../src/__mocks__/obsidian";
import { vi } from "vitest";
import { generateHTML } from "../../src/texto/core/helpers/generateHTML";
import { FIXTURES } from "../fixtures";

describe("imageBaseName", () => {
  it("keeps the file name for slashed and bare vault paths alike", () => {
    expect(imageBaseName("notes/pic.png")).toBe("pic.png");
    expect(imageBaseName("pic.png")).toBe("pic.png"); // no slash: name used whole
    expect(imageBaseName("a.png")).toBe("a.png");
    expect(imageBaseName("notes/my file?.png")).toBe("my file-.png");
  });
});

describe("createImageNameResolver", () => {
  const vaultFiles = new Set([
    "img/a.png",
    "other/a.png",
    "img/b.jpeg",
    "notes/secret.md",
  ]);
  const app = {
    vault: {
      getAbstractFileByPath: (p: string) =>
        vaultFiles.has(p) ? new TFile(p) : null,
    },
  };

  it("returns null for files missing from the vault", () => {
    const resolve = createImageNameResolver(app as never);
    expect(resolve("img/nope.png")).toBeNull();
  });

  it("refuses non-image files: a crafted note cannot publish vault files", () => {
    // The path arrives from note data — a shared note naming any vault
    // file (a private .md, a .um container) must not be copied into the
    // public site folder by the export.
    const resolve = createImageNameResolver(app as never);
    expect(resolve("notes/secret.md")).toBeNull();
  });

  it("deduplicates by vault path and resolves cross-folder name collisions", () => {
    const resolve = createImageNameResolver(app as never);
    expect(resolve("img/a.png")).toBe("a.png");
    expect(resolve("img/a.png")).toBe("a.png"); // same source → same file
    expect(resolve("other/a.png")).toBe("a-2.png"); // collision → suffix
    expect(resolve("img/b.jpeg")).toBe("b.jpeg");
  });
});

describe("createExportNameAllocator", () => {
  it("allocates collision-free names across images and diagrams", () => {
    const allocator = createExportNameAllocator();
    expect(allocator.allocate("a", ".png")).toBe("a.png");
    expect(allocator.allocate("a", ".png")).toBe("a-2.png"); // same stem
    expect(allocator.claim("b.png")).toBe(true);
    expect(allocator.claim("b.png")).toBe(false); // already taken
    expect(allocator.allocate("b", ".png")).toBe("b-2.png");
  });

  it("a vault image named diagram-1.svg never overwrites a diagram", () => {
    const vaultFiles = new Set(["img/diagram-1.svg"]);
    const app = {
      vault: {
        getAbstractFileByPath: (p: string) =>
          vaultFiles.has(p) ? new TFile(p) : null,
      },
    };
    const allocator = createExportNameAllocator();
    const resolve = createImageNameResolver(app as never, allocator);

    // the image claimed the name first (export order: pages, then files)
    expect(resolve("img/diagram-1.svg")).toBe("diagram-1.svg");
    expect(allocator.allocate("diagram-1", ".svg")).toBe("diagram-1-2.svg");

    // and the other way around: the diagram first, the image second
    const allocator2 = createExportNameAllocator();
    expect(allocator2.allocate("diagram-1", ".svg")).toBe("diagram-1.svg");
    const resolve2 = createImageNameResolver(app as never, allocator2);
    expect(resolve2("img/diagram-1.svg")).toBe("diagram-1-2.svg");
  });
});

describe("exportNoteAsWebsite", () => {
  it("escapes a hostile note title in the page meta (slug stays plain)", async () => {
    const writes = new Map<string, string | ArrayBuffer>();
    const app = {
      vault: {
        createFolder: vi.fn(async () => {}),
        getAbstractFileByPath: vi.fn(() => null),
        adapter: {
          write: vi.fn(async (path: string, data: string) => {
            writes.set(path, data);
          }),
          writeBinary: vi.fn(async () => {}),
          readBinary: vi.fn(async () => new ArrayBuffer(0)),
        },
      },
    };
    const file = new TFile("Notes/x.note");
    file.stat = { ctime: 1700000000000, mtime: 1700000001000, size: 1 };
    const doc = {
      type: "noteDoc",
      content: [
        {
          type: "noteTitle",
          content: [
            { type: "text", text: "</title><script>alert(1)</script>" },
          ],
        },
        { type: "paragraph", content: [{ type: "text", text: "Body" }] },
      ],
    };

    const result = await exportNoteAsWebsite(
      app as never,
      file,
      doc as never,
      "export",
    );

    const html = writes.get(result.folder + "/index.html") as string;
    expect(html).toContain(
      "<title>&lt;/title&gt;&lt;script&gt;alert(1)&lt;/script&gt;</title>",
    );
    expect(html).not.toContain("<script>alert(1)");
  });
});

describe("titleToSlug", () => {
  it("transliterates Russian titles the same way as the blog export", () => {
    expect(titleToSlug("Состояние GraphQL 2022")).toBe(
      "Sostoyanie-GraphQL-2022",
    );
    expect(titleToSlug("Использование Vue.js для создания")).toBe(
      "Ispol-zovanie-Vue-js-dlya-sozdaniya",
    );
  });

  it("replaces everything outside [a-zA-Z0-9-_] with '-'", () => {
    expect(titleToSlug("Web Components: основы!")).toBe(
      "Web-Components--osnovy--",
    );
    expect(titleToSlug("a/b\\c:d")).toBe("a-b-c-d");
  });

  it("keeps latin titles intact", () => {
    expect(titleToSlug("Plain-English_title 42")).toBe(
      "Plain-English_title-42",
    );
  });

  it("degrades CJK titles to dashes (caller falls back to a neutral name)", () => {
    expect(titleToSlug("测试笔记")).toMatch(/^-+$/);
  });
});

describe("extractPreview", () => {
  it("takes the title from noteTitle and the description from the first paragraph", () => {
    const doc = {
      type: "noteDoc",
      content: [
        { type: "noteTitle", content: [{ type: "text", text: "  My title " }] },
        {
          type: "paragraph",
          content: [
            { type: "text", text: "First paragraph " },
            { type: "text", marks: [{ type: "bold" }], text: "text" },
          ],
        },
        { type: "paragraph", content: [{ type: "text", text: "Second" }] },
      ],
    };

    expect(extractPreview(doc)).toEqual({
      title: "My title",
      description: "First paragraph text",
      previewImageId: null,
    });
  });

  it("escapes the description for a double-quoted attribute", () => {
    const doc = {
      type: "noteDoc",
      content: [
        { type: "noteTitle" },
        {
          type: "paragraph",
          content: [
            { type: "text", text: `a & b < c > " d ' e` },
          ],
        },
      ],
    };

    expect(extractPreview(doc).description).toBe(
      "a &amp; b &lt; c &gt; &quot; d &apos; e",
    );
  });

  it("truncates long descriptions", () => {
    const doc = {
      type: "noteDoc",
      content: [
        { type: "noteTitle" },
        { type: "paragraph", content: [{ type: "text", text: "x".repeat(500) }] },
      ],
    };

    const { description } = extractPreview(doc);
    expect(description.length).toBeLessThanOrEqual(200);
    expect(description.endsWith("…")).toBe(true);
  });

  it("prefers the noteSummary block (notepad title pages) for the description", () => {
    const doc = {
      type: "noteDoc",
      content: [
        { type: "noteTitle", content: [{ type: "text", text: "Title" }] },
        {
          type: "noteSummary",
          content: [{ type: "text", text: "Summary line" }],
        },
        { type: "paragraph", content: [{ type: "text", text: "First paragraph" }] },
      ],
    };

    expect(extractPreview(doc).description).toBe("Summary line");
  });

  it("falls through an empty summary to the first paragraph", () => {
    const doc = {
      type: "noteDoc",
      content: [
        { type: "noteTitle" },
        { type: "noteSummary" },
        { type: "paragraph", content: [{ type: "text", text: "First paragraph" }] },
      ],
    };

    expect(extractPreview(doc).description).toBe("First paragraph");
  });

  it("finds the first image node id", () => {
    const doc = {
      type: "noteDoc",
      content: [
        { type: "noteTitle" },
        { type: "paragraph", content: [{ type: "text", text: "intro" }] },
        {
          type: "image",
          attrs: { data: { id: "attachments/photo.png" } },
        },
      ],
    };

    expect(extractPreview(doc).previewImageId).toBe("attachments/photo.png");
  });
});

describe("postProcessForExport: wikilinks", () => {
  const resolveTarget = () => null;

  it("a committed wikilink keeps the label but drops the vault path", async () => {
    const result = await postProcessForExport(
      '<p>see <span class="texto-wikilink" data-wiki-path="notes/plan.um">plan</span></p>',
      resolveTarget,
    );
    expect(result.html).toContain("plan</span>");
    expect(result.html).toContain('class="texto-wikilink"');
    expect(result.html).not.toContain("data-wiki-path");
    expect(result.html).not.toContain("notes/plan.um");
  });

  it("a legacy raw pattern renders as the highlighted label, not raw syntax", async () => {
    const result = await postProcessForExport(
      "<p>see [[notes/plan.um|the plan]] now</p>",
      resolveTarget,
    );
    expect(result.html).toContain("<span class=\"texto-wikilink\">the plan</span>");
    expect(result.html).not.toContain("[[");
  });

  it("raw syntax inside code stays literal", async () => {
    const result = await postProcessForExport(
      "<pre><code>[[kept.md]]</code></pre>",
      resolveTarget,
    );
    expect(result.html).toContain("[[kept.md]]");
  });
});

describe("postProcessForExport", () => {
  const html = [
    "<p>before</p>",
    '<texto-extension-image data-src="img/a.png" data-filename="a.png" data-align="wrap-right" data-width="40%"></texto-extension-image>',
    '<texto-extension-image data-src="img/b.png" data-filename="b.png"></texto-extension-image>',
    '<texto-extension-image data-src="img/missing.png" data-filename="missing.png"></texto-extension-image>',
    '<texto-extension-image data-src="img/a.png" data-filename="a.png" data-align="full"></texto-extension-image>',
    '<texto-extension-attachment data-src="docs/file.pdf"></texto-extension-attachment>',
    "<p>after</p>",
  ].join("");

  // "img/missing.png" is not in the vault; others resolve to file names.
  const files = new Set(["img/a.png", "img/b.png"]);
  const resolveTarget = (vaultPath: string) =>
    files.has(vaultPath) ? vaultPath.split("/").pop()! : null;

  it("converts images to figures with data-align and explicit widths", async () => {
    const result = await postProcessForExport(html, resolveTarget);

    expect(result.images).toEqual(["img/a.png", "img/b.png"]);
    expect(result.missing).toEqual(["img/missing.png"]);
    expect(result.removedAttachments).toBe(1);

    const figures = result.html.match(/<figure[^>]*>.*?<\/figure>/g) ?? [];
    expect(figures).toHaveLength(3);

    // wrap-right with an explicit user width: align via data-align, width inline
    expect(figures[0]).toContain('src="images/a.png"');
    expect(figures[0]).toContain('alt="a.png"');
    expect(figures[0]).toContain('data-align="wrap-right"');
    expect(figures[0]).toContain('style="width: 40%;"');

    // default layout ("left"), no explicit width — no inline style
    expect(figures[1]).toContain('src="images/b.png"');
    expect(figures[1]).toContain('data-align="left"');
    expect(figures[1]).not.toContain("style=");

    // the second a.png occurrence is full-bleed
    expect(figures[2]).toContain('data-align="full"');
    expect(figures[2]).not.toContain("style=");
  });

  it("reuses one file for repeated images and drops unavailable ones", async () => {
    const result = await postProcessForExport(html, resolveTarget);

    // both a.png occurrences reference the same single exported file
    expect(result.html.match(/images\/a\.png/g)).toHaveLength(2);
    // the missing image's figure is not on the page
    expect(result.html).not.toContain("missing.png");
    expect(result.html).toContain("<p>before</p>");
    expect(result.html).toContain("<p>after</p>");
  });

  it("keeps documents without media untouched", async () => {
    const result = await postProcessForExport("<p>text</p>", resolveTarget);
    expect(result).toEqual({
      html: "<p>text</p>",
      images: [],
      missing: [],
      removedAttachments: 0,
      droppedDiagrams: 0,
      diagrams: [],
    });
  });
});

describe("postProcessForExport: code blocks and checkboxes", () => {
  it("wraps code blocks with the language label and a copy button", async () => {
    const html = `<pre><code autocomplete="off" class="language-js language-javascript"><div class="l">var a;</div></code></pre>`;
    const result = await postProcessForExport(html, () => null);

    expect(result.html).toContain('<div class="hljs-codeblock">');
    // canonical display name, as the editor's picker shows it
    expect(result.html).toContain( '>JavaScript</span>');
    expect(result.html).toContain('hljs-codeblock__btn--copy');
    expect(result.html).toContain('hljs-codeblock__btn-ico--copy');
    expect(result.html).toContain('hljs-codeblock__btn-ico--check');
    // the code rows survive the re-wrapping
    expect(result.html).toContain('<div class="l">var a;</div>');
  });

  it("falls back to 'auto' and marks soft-wrapped blocks", async () => {
    const html = `<pre><code class="" wrap="true"><div class="l">x</div></code></pre>`;
    const result = await postProcessForExport(html, () => null);

    expect(result.html).toContain(">auto</span>");
    expect(result.html).toContain('class="hljs-codeblock is-wrapped"');
  });

  it("disables task checkboxes", async () => {
    const html = `<ul data-type="taskList"><li data-type="taskItem" data-checked="true"><label><input type="checkbox" checked="checked"><span></span></label><div><p>done</p></div></li></ul>`;
    const result = await postProcessForExport(html, () => null);

    expect(result.html).toContain('type="checkbox" checked="checked" disabled=""');
  });

  it("names each checkbox from its own paragraphs without nested task text", async () => {
    const task = (body: string) =>
      `<li data-type="taskItem"><label><input type="checkbox"><span></span></label><div>${body}</div></li>`;
    const child = task("<p>Проверить отчёт</p>");
    const parent = task(`<p>Сдать <strong>проект</strong></p><p>до пятницы</p><ul>${child}</ul>`);
    const result = await postProcessForExport(`<ul>${parent}</ul>`, () => null);
    const doc = new DOMParser().parseFromString(result.html, "text/html");
    expect(Array.from(doc.querySelectorAll("input"), el => el.getAttribute("aria-label")))
      .toEqual(["Сдать проект до пятницы", "Проверить отчёт"]);
  });

  it("emits the copy handler script from the page template", () => {
    const html = buildPageHtml({
      title: "t",
      description: "",
      previewImageSrc: null,
      created: "2026-01-01T00:00:00.000Z",
      modified: "2026-01-01T00:00:00.000Z",
      sections: [""],
    });

    expect(html).toContain("hljs-codeblock__btn--copy");
    expect(html).toContain("clipboard");
  });
});


describe("postProcessForExport: mermaid diagrams", () => {
  const MERMAID_HTML =
    '<texto-extension-mermaid data-code="graph TD"></texto-extension-mermaid>';
  const SVG =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 2 2"><path d="M0 0"/></svg>';
  const STRETCHY_SVG =
    '<svg xmlns="http://www.w3.org/2000/svg" width="100%" style="max-width: 2px;" viewBox="0 0 2 2"><path d="M0 0"/></svg>';

  it("pins the natural size from the viewBox so the file keeps it", async () => {
    // mermaid's useMaxWidth mode: width="100%" + only a max-width cap —
    // the <img> would stretch the diagram over the column without this
    const result = await postProcessForExport(
      MERMAID_HTML,
      () => null,
      async () => STRETCHY_SVG,
    );
    expect(result.diagrams[0]?.svg).toContain('width="2"');
    expect(result.diagrams[0]?.svg).toContain('height="2"');
  });

  it("leaves diagrams without a usable viewBox untouched", async () => {
    const noViewBox = await postProcessForExport(
      MERMAID_HTML,
      () => null,
      async () => '<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0"/></svg>',
    );
    expect(noViewBox.diagrams[0]?.svg).not.toContain('width="');
    expect(noViewBox.diagrams[0]?.svg).not.toContain('height="');

    const zeroViewBox = await postProcessForExport(
      MERMAID_HTML,
      () => null,
      async () => '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 0 0"><path d="M0 0"/></svg>',
    );
    expect(zeroViewBox.diagrams[0]?.svg).not.toContain('width="');
  });

  it("compiles diagrams to an SVG file referenced by <img>", async () => {
    const result = await postProcessForExport(MERMAID_HTML, () => null, async () => SVG);
    expect(result.droppedDiagrams).toBe(0);
    expect(result.diagrams).toEqual([
      { name: "diagram-1.svg", svg: expect.stringContaining("<svg") },
    ]);
    expect(result.html).toContain('<figure class="mermaid-figure">');
    expect(result.html).toContain('src="images/diagram-1.svg"');
    // no inline SVG markup on the page
    expect(result.html).not.toContain("<svg");
  });

  it("carries data-align onto the exported figure", async () => {
    const html =
      '<texto-extension-mermaid data-code="graph TD" data-align="center"></texto-extension-mermaid>';
    const result = await postProcessForExport(html, () => null, async () => SVG);
    expect(result.html).toContain('figure class="mermaid-figure" data-align="center"');
  });

  it("numbers diagrams through the caller's allocator (notepad-wide order)", async () => {
    const two = `${MERMAID_HTML}${MERMAID_HTML}`;
    const result = await postProcessForExport(
      two,
      () => null,
      async () => SVG,
      (seq) => `diagram-${seq + 10}.svg`,
    );
    expect(result.diagrams.map((d) => d.name)).toEqual([
      "diagram-11.svg",
      "diagram-12.svg",
    ]);
    expect(result.html).toContain('src="images/diagram-11.svg"');
    expect(result.html).toContain('src="images/diagram-12.svg"');
  });

  it("drops diagrams when rendering fails, markup is bad, or no callback", async () => {
    const failed = await postProcessForExport(MERMAID_HTML, () => null, async () => null);
    expect(failed.droppedDiagrams).toBe(1);
    expect(failed.diagrams).toEqual([]);
    expect(failed.html).not.toContain("texto-extension-mermaid");

    const badMarkup = await postProcessForExport(MERMAID_HTML, () => null, async () => "<div>not svg</div>");
    expect(badMarkup.droppedDiagrams).toBe(1);

    const noCallback = await postProcessForExport(MERMAID_HTML, () => null);
    expect(noCallback.droppedDiagrams).toBe(1);
  });
});

describe("buildPageHtml", () => {
  it("builds a standalone document with relative assets and og meta", () => {
    const html = buildPageHtml({
      title: "My note",
      description: "escaped &apos; text",
      previewImageSrc: "images/cover.png",
      created: "2026-01-01T00:00:00.000Z",
      modified: "2026-01-02T00:00:00.000Z",
      sections: ["<p>hello</p>"],
    });

    expect(html.startsWith("<!DOCTYPE html>")).toBe(true);
    expect(html).toContain('<link href="main.css" rel="stylesheet">');
    expect(html).toContain('<meta property="og:image" content="images/cover.png">');
    expect(html).toContain(
      '<meta property="article:published_time" content="2026-01-01T00:00:00.000Z">',
    );
    expect(html).toContain('<article class="texto-editor">');
    expect(html).toContain("<p>hello</p>");
    expect(html).not.toContain('class="export-page"');
    // assets and links are relative — the page is location-independent
    expect(html).not.toContain('src="/');
    expect(html).not.toContain('href="/');
    expect(html).toContain('<link href="main.css"');
    // no blog-specific branding in the generic export
    expect(html).not.toContain("inscriptum-footer");
    expect(html).not.toContain("Copyright");
  });

  it("omits image meta when there is no preview image", () => {
    const html = buildPageHtml({
      title: "t",
      description: "",
      previewImageSrc: null,
      created: "2026-01-01T00:00:00.000Z",
      modified: "2026-01-01T00:00:00.000Z",
      sections: [""],
    });

    expect(html).not.toContain("og:image");
    expect(html).not.toContain("twitter:image");
  });

  it("wraps every section as its own <section> in order", () => {
    const html = buildPageHtml({
      title: "t",
      description: "",
      previewImageSrc: null,
      created: "2026-01-01T00:00:00.000Z",
      modified: "2026-01-01T00:00:00.000Z",
      sections: ["<p>one</p>", "<p>two</p>"],
    });

    expect(
      html.match(/<section>/g)?.length,
    ).toBe(2);
    expect(html.indexOf("<p>one</p>")).toBeLessThan(html.indexOf("<p>two</p>"));
  });

  it("anchors sections by id when sectionIds are given", () => {
    const html = buildPageHtml({
      title: "t",
      description: "",
      previewImageSrc: null,
      created: "2026-01-01T00:00:00.000Z",
      modified: "2026-01-01T00:00:00.000Z",
      sections: ["<p>one</p>", "<p>two</p>"],
      sectionIds: ["page-1", "page-2"],
    });

    expect(html).toContain('<section id="page-1">');
    expect(html).toContain('<section id="page-2">');
  });

  it("renders the contents drawer only when toc entries are provided", () => {
    const withToc = buildPageHtml({
      title: "t",
      description: "",
      previewImageSrc: null,
      created: "2026-01-01T00:00:00.000Z",
      modified: "2026-01-01T00:00:00.000Z",
      sections: ["<p>one</p>", "<p>two</p>"],
      sectionIds: ["page-1", "page-2"],
      toc: [
        { href: "#page-1", label: "Cover", num: "" },
        { href: "#page-2", label: "a &lt; b", num: "1", empty: true },
      ],
    });

    expect(withToc).toContain('class="toc-toggle"');
    const drawer = new DOMParser().parseFromString(withToc, "text/html").querySelector("nav.toc-drawer.ins-notebook-drawer");
    expect(drawer).not.toBeNull();
    // editor-look rows: number gutter + header, ☰/✕ morph glyphs
    expect(
      withToc.match(/<a class="toc-item is-cover" href="#page-1" title="Cover"><span class="toc-numb"><\/span><span class="toc-header">Cover<\/span>/),
    ).toBeTruthy();
    expect(
      withToc.match(/<a class="toc-item is-empty" href="#page-2" title="a &lt; b"><span class="toc-numb">1<\/span><span class="toc-header">a &lt; b<\/span>/),
    ).toBeTruthy();
    expect(withToc).toContain('class="icon-menu"');
    expect(withToc).toContain('class="icon-close"');
    // toggle script + drawer wiring are on the page
    expect(withToc.match(/<script>/g)?.length).toBe(2);
    expect(withToc).toContain('aria-controls="toc-drawer"');
    // the toggle rides the drawer (editor navigator mechanics): it is the
    // nav's first child, the list follows it
    expect(drawer?.firstElementChild?.matches(".toc-toggle")).toBe(true);
    expect(drawer?.children[1]?.matches("ul.toc-list")).toBe(true);

    const withoutToc = buildPageHtml({
      title: "t",
      description: "",
      previewImageSrc: null,
      created: "2026-01-01T00:00:00.000Z",
      modified: "2026-01-01T00:00:00.000Z",
      sections: ["<p>one</p>"],
    });

    expect(withoutToc).not.toContain("toc-toggle");
    expect(withoutToc).not.toContain("toc-drawer");
    expect(withoutToc.match(/<script>/g)?.length).toBe(1);
  });

  it("ships the figure lightbox script only when figures are present", () => {
    const base = {
      title: "t",
      description: "",
      previewImageSrc: null,
      created: "2026-01-01T00:00:00.000Z",
      modified: "2026-01-01T00:00:00.000Z",
    };
    const withFigure = buildPageHtml({
      ...base,
      sections: [
        "<p>one</p>",
        '<figure data-align="center"><img src="images/image-1.png" alt=""></figure>',
      ],
    });
    expect(withFigure).toContain("site-lightbox");
    expect(withFigure).toContain("article figure");
    // copy + lightbox, no toc
    expect(withFigure.match(/<script>/g)?.length).toBe(2);

    const withMermaidFigure = buildPageHtml({
      ...base,
      sections: [
        '<figure class="mermaid-figure"><img src="images/diagram-1.svg" alt=""></figure>',
      ],
    });
    expect(withMermaidFigure).toContain("site-lightbox");

    const withoutFigures = buildPageHtml({
      ...base,
      sections: ["<p>one</p>", "<p>two</p>"],
    });
    expect(withoutFigures).not.toContain("site-lightbox");
    expect(withoutFigures.match(/<script>/g)?.length).toBe(1);
  });
});

describe("export serialization", () => {
  it("serializes the rich fixture to blog-compatible HTML", () => {
    const html = generateHTML(
      FIXTURES.rich,
      getExportExtensions(),
    );

    // pre-highlighted code rows, as the inscriptum blog export does
    expect(html).toContain('<pre><code');
    expect(html).toContain('<div class="l">');
    expect(html).toMatch(/<span class="hljs-[a-z]+">/);
    // task list markup expected by the main.css styles
    expect(html).toContain("ul");
    expect(html).toContain("taskList");
    // no editor-only custom elements leak into the page
    expect(html).not.toContain("texto-extension");
  });

  it("maps the serialized fixture in one pass", async () => {
    const html = generateHTML(FIXTURES.rich, getExportExtensions());
    const result = await postProcessForExport(html, () => null);
    expect(result.images).toEqual([]);
  });
});
