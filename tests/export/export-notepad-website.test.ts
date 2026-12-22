import { describe, expect, it, vi } from "vitest";
import { TFile, Notice } from "../../src/__mocks__/obsidian";
import { countPageWords, formatPageDate, formatPageWordCount } from "../../src/um-editor/pageMetadata";
import { exportDocument } from "../../src/export/core";
import { UmDocument } from "../../src/storage/um/umDocument";
import type { UmNoteDescriptor } from "../../src/storage/um/umTypes";
import type { JSONContent } from "../../src/texto/core/@types";
import {
  createAssetNameResolver,
  exportUmAsWebsite,
} from "../../src/export/exportUmWebsite";
import { createExportNameAllocator } from "../../src/export/siteFiles";
import { readAssetDescriptors } from "../../src/storage/um/umContainer";

/** Asset descriptors snapshot, as the export builds it before awaiting. */
function assetMeta(um: UmDocument) {
  return new Map(
    readAssetDescriptors(um.data.manifest).map((a) => [a.id, a]),
  );
}

const TEXT_ENCODER = new TextEncoder();

function titlePageDoc(): JSONContent {
  return {
    type: "noteDoc",
    content: [
      {
        type: "noteTitle",
        content: [{ type: "text", text: "Мой блокнот" }],
      },
      {
        type: "noteSummary",
        content: [{ type: "text", text: "Summary from the title page" }],
      },
      { type: "paragraph", content: [{ type: "text", text: "Intro" }] },
    ],
  };
}

function plainPageDoc(): JSONContent {
  return {
    type: "noteDoc",
    content: [
      {
        type: "heading",
        attrs: { level: 2 },
        content: [{ type: "text", text: "Page two" }],
      },
    ],
  };
}

/** A notepad with a title page (schema title) and one plain page; both
 *  carry explicit modifiedAt stamps so the meta dates are deterministic. */
function makeUm(): {
  um: UmDocument;
  title: UmNoteDescriptor;
  page: UmNoteDescriptor;
} {
  const um = UmDocument.empty();
  const title = um.addNote(undefined, "Мой блокнот");
  um.setNoteContent(title.id, titlePageDoc());
  const page = um.addNote(title.id, "Page two");
  um.setNoteContent(page.id, plainPageDoc());
  title.modifiedAt = 1789999999000;
  page.modifiedAt = 1790000000000;
  return { um, title, page };
}

interface TestApp {
  app: unknown;
  writes: Map<string, string | ArrayBuffer>;
}

function makeApp(caseInsensitive = false): TestApp {
  const key = (path: string) => caseInsensitive ? path.normalize("NFC").toLowerCase() : path;
  const writes = new Map<string, string | ArrayBuffer>();
  const folders = new Set<string>();
  const app = {
    vault: {
      createFolder: vi.fn(async (path: string) => { folders.add(key(path)); }),
      getAbstractFileByPath: vi.fn(() => null),
      readBinary: vi.fn(async () => new ArrayBuffer(0)),
      adapter: {
        write: vi.fn(async (path: string, data: string) => {
          writes.set(key(path), data);
        }),
        writeBinary: vi.fn(async (path: string, data: ArrayBuffer) => {
          writes.set(key(path), data);
        }),
        readBinary: vi.fn(async () => new ArrayBuffer(0)),
        exists: vi.fn(async (path: string) => writes.has(key(path)) || folders.has(key(path))),
        read: vi.fn(async (path: string) => writes.get(key(path)) as string),
        remove: vi.fn(async (path: string) => { writes.delete(key(path)); }),
      },
    },
  };
  return { app, writes };
}

function makeFile(name = "Notes/Мой блокнот.um"): TFile {
  const file = new TFile(name);
  file.stat = { ctime: 1700000000000, mtime: 1700000001000, size: 10 };
  return file;
}

const SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 2 2"><path d="M0 0"/></svg>';
const renderDiagram = async () => SVG;

describe("createAssetNameResolver", () => {
  it("assigns stable, collision-free names in order of first use", () => {
    const { um } = makeUm();
    const a = um.addAsset(TEXT_ENCODER.encode("one"), "a.png", "image/png");
    const b = um.addAsset(TEXT_ENCODER.encode("two"), "b.png", "image/png");

    const resolve = createAssetNameResolver(
      assetMeta(um),
      um.data.assets,
      createExportNameAllocator(),
    );
    expect(resolve(a.id)).toBe("image-1.png");
    expect(resolve(a.id)).toBe("image-1.png"); // same asset → same file
    expect(resolve(b.id)).toBe("image-2.png");
  });

  it("returns null for ids outside the asset registry and for descriptors without bytes", () => {
    const { um } = makeUm();
    const resolve = createAssetNameResolver(
      assetMeta(um),
      um.data.assets,
      createExportNameAllocator(),
    );

    // never a container asset (an external vault link)
    expect(resolve("attachments/external.png")).toBeNull();

    // manifest lists the asset but the archive lost the binary
    um.data.manifest.assets = [
      {
        id: "01M3GHOSTASSETGHOSTGHOST",
        path: "assets/01M3GHOSTASSETGHOSTGHOST.png",
        type: "image/png",
      },
    ];
    expect(resolve("01M3GHOSTASSETGHOSTGHOST")).toBeNull();
  });
});

describe("exportNotepadAsWebsite", () => {
  it("matches a single-page export and a skipped first page", async () => {
    const { um, title, page } = makeUm();
    const file = makeFile();
    const { app, writes } = makeApp();
    const single = await exportUmAsWebsite(app as never, file, um, "export", { pageId: page.id });
    const doc = um.noteContent(page.id)!;
    const singleCore = await exportDocument({ title: page.title!, created: new Date(file.stat.ctime).toISOString(), modified: new Date(page.modifiedAt!).toISOString(), pages: [{ document: doc, order: page.order, title: page.title! }], includeSectionIds: true }, { resolveImage: () => null, renderDiagram });
    expect(singleCore.html).toBe(writes.get(`${single.folder}/index.html`));

    vi.spyOn(um, "isNoteOpenable").mockImplementation((id) => id !== title.id);
    const skipped = await exportUmAsWebsite(app as never, file, um, "export", {});
    const stamp = page.modifiedAt!;
    const result = await exportDocument({ title: title.title!, created: new Date(file.stat.ctime).toISOString(), modified: new Date(stamp).toISOString(), pages: [{ document: um.noteContent(title.id)!, openable: false, order: title.order, title: title.title! }, { document: doc, order: page.order, title: page.title!, foldMetadata: { date: formatPageDate(stamp, "L LT"), timestamp: formatPageDate(stamp, "YYYY-MM-DD HH:mm:ss"), words: formatPageWordCount(countPageWords(doc)) } }], foldPages: true, showContents: true }, { resolveImage: () => null, renderDiagram });
    expect(result.skippedPages).toBe(1);
    expect(result.html).toBe(writes.get(`${skipped.folder}/index.html`));
  });
  it("matches the portable renderer for a multi-page notebook", async () => {
    const { um } = makeUm();
    const { app, writes } = makeApp();
    const file = makeFile();
    const existing = await exportUmAsWebsite(app as never, file, um, "export", {});
    const pages = um.notes().map((page) => {
      const document = um.noteContent(page.id)!;
      const stamp = page.modifiedAt ?? file.stat.mtime;
      return { document, order: page.order, title: page.title ?? "", foldMetadata: {
        date: formatPageDate(stamp, "L LT"), timestamp: formatPageDate(stamp, "YYYY-MM-DD HH:mm:ss"), words: formatPageWordCount(countPageWords(document)),
      } };
    });
    const result = await exportDocument({ title: "Мой блокнот", created: new Date(file.stat.ctime).toISOString(), modified: new Date(1790000000000).toISOString(), pages, foldPages: true, showContents: true }, { resolveImage: () => null, renderDiagram });
    expect(result.html).toBe(writes.get(`${existing.folder}/index.html`));
  });
  it("writes one index.html with both pages, title-page meta, assets and diagrams", async () => {
    const { um } = makeUm();
    const asset = um.addAsset(
      TEXT_ENCODER.encode("png-bytes"),
      "pic.png",
      "image/png",
    );
    const page = um.notes().find((d) => d.order === 1)!;
    um.setNoteContent(page.id, {
      type: "noteDoc",
      content: [
        {
          type: "image",
          attrs: { data: { id: asset.id, filename: "pic.png" } },
        },
        {
          type: "mermaid",
          attrs: { code: "graph TD", align: "center" },
        },
        { type: "paragraph", content: [{ type: "text", text: "Body" }] },
      ],
    });
    // setNoteContent restamps modifiedAt — pin it back for the date assert
    page.modifiedAt = 1790000000000;

    const { app, writes } = makeApp();
    const result = await exportUmAsWebsite(
      app as never,
      makeFile(),
      um,
      "export",
      {},
    );

    expect(result.folder).toBe("export/Moj-bloknot");
    expect(result.droppedDiagrams).toBe(0);
    expect(result.removedAttachments).toBe(0);
    expect(result.skippedPages).toBe(0);
    expect(result.missingImages).toEqual([]);

    const index = writes.get("export/Moj-bloknot/index.html") as string;
    expect(index).toBeTruthy();
    // meta from the title page (order 0): title, summary as description
    expect(index).toContain("<title>Мой блокнот</title>");
    expect(index).toContain('content="Summary from the title page"');
    // pages flow in order: title page intro before the plain page body
    expect(index.indexOf("Intro")).toBeLessThan(index.indexOf("Body"));
    expect(index.match(/<section[ >]/g)?.length).toBe(2);
    expect(index).toContain('class="mermaid-source" data-align="center"');
    expect(index).toContain("graph TD");
    expect(index).toContain("@license DOMPurify");
    expect(index).not.toContain('src="images/diagram-1.svg"');
    // created from the .um file's ctime; modified from the manifest's
    // latest modifiedAt (1790000000000 → 2026-09-21), not the file mtime
    expect(index).toContain('content="2023-11-14T22:13:20.000Z"');
    expect(index).toContain('content="2026-09-21T14:13:20.000Z"');

    // main.css is written next to the page (vitest hands back "" for the
    // ?raw import, so assert the write, not the content)
    expect(writes.has("export/Moj-bloknot/main.css")).toBe(true);
    const png = writes.get("export/Moj-bloknot/images/image-1.png");
    expect(Array.from(new Uint8Array(png as ArrayBuffer))).toEqual(
      Array.from(TEXT_ENCODER.encode("png-bytes")),
    );
    expect(writes.has("export/Moj-bloknot/images/diagram-1.svg")).toBe(false);
  });

  it("counts unresolvable images and attachments in the result and the Notice", async () => {
    const { um } = makeUm();
    const page = um.notes().find((d) => d.order === 1)!;
    um.setNoteContent(page.id, {
      type: "noteDoc",
      content: [
        // not a container asset (external vault link) → dropped
        { type: "image", attrs: { data: { id: "attachments/outer.png" } } },
        { type: "attachment", attrs: { data: { id: "docs/file.pdf" } } },
      ],
    });

    const { app, writes } = makeApp();
    const result = await exportUmAsWebsite(
      app as never,
      makeFile(),
      um,
      "export",
      {},
    );

    expect(result.missingImages).toEqual(["attachments/outer.png"]);
    expect(result.removedAttachments).toBe(1);
    expect(Notice.messages.some((m) => m.includes("1 image unavailable"))).toBe(
      true,
    );
    expect(
      Notice.messages.some((m) => m.includes("1 attachment skipped")),
    ).toBe(true);
    // no images/ write happened
    expect([...writes.keys()].filter((p) => p.includes("images/"))).toEqual([]);
  });

  it("skips pages this editor cannot interpret and reports them", async () => {
    const { um, page } = makeUm();
    const future = um.addNote(page.id, "From the future");
    um.setNoteContent(future.id, plainPageDoc());
    future.schema = "future-family";
    future.schemaVersion = 999;

    const { app, writes } = makeApp();
    const result = await exportUmAsWebsite(
      app as never,
      makeFile(),
      um,
      "export",
      {},
    );

    expect(result.skippedPages).toBe(1);
    expect(Notice.messages.some((m) => m.includes("1 page skipped"))).toBe(
      true,
    );
    const html = writes.get("export/Moj-bloknot/index.html") as string;
    // the unsupported page contributes no section; the rest still exports
    expect(html).not.toContain("From the future");
    expect(html).toContain("Page two");
  });

  it("does not emit title-page meta from a title page it cannot interpret", async () => {
    const { um } = makeUm();
    const asset = um.addAsset(
      TEXT_ENCODER.encode("png-bytes"),
      "pic.png",
      "image/png",
    );
    // the title page is from a future version: unparseable content, but
    // the manifest still carries its title and the archive the asset
    um.setNoteContent(um.notes()[0]!.id, {
      type: "noteDoc",
      content: [
        {
          type: "image",
          attrs: { data: { id: asset.id, filename: "pic.png" } },
        },
      ],
    });
    um.notes()[0]!.schema = "future-family";
    um.notes()[0]!.schemaVersion = 999;

    const { app, writes } = makeApp();
    const result = await exportUmAsWebsite(
      app as never,
      makeFile(),
      um,
      "export",
      {},
    );

    expect(result.skippedPages).toBe(1);
    const html = writes.get("export/Moj-bloknot/index.html") as string;
    // no og:image pointing at a file that was never written
    expect(html).not.toContain("og:image");
    expect(html).toContain("<title>Мой блокнот</title>"); // manifest title
    expect(writes.has("export/Moj-bloknot/images/image-1.png")).toBe(false);
  });

  it("renders folded metadata from the page and falls back to the file date", async () => {
    const { um } = makeUm();
    const page = um.notes().find((d) => d.order === 1)!;
    um.setNoteContent(page.id, plainPageDoc());
    delete page.modifiedAt;
    const file = makeFile();
    const { app, writes } = makeApp();
    await exportUmAsWebsite(app as never, file, um, "export", {});
    const html = writes.get("export/Moj-bloknot/index.html") as string;
    const doc = new DOMParser().parseFromString(html, "text/html");
    const summary = doc.querySelector("#page-2 summary")!;
    expect(summary.querySelector(".export-page__meta")?.textContent).toContain(`${formatPageDate(file.stat.mtime, "L LT")} · 2 words`);
    expect(summary.querySelector(".export-page__meta")?.getAttribute("title")).toBe(formatPageDate(file.stat.mtime, "YYYY-MM-DD HH:mm:ss"));
    expect(summary.querySelector(".export-page__order")?.textContent).toBe("1");
  });

  it("anchors pages and renders the contents drawer from page titles", async () => {
    const { um } = makeUm();
    const { app, writes } = makeApp();
    await exportUmAsWebsite(
      app as never,
      makeFile(),
      um,
      "export",
      {},
    );

    const html = writes.get("export/Moj-bloknot/index.html") as string;
    // stable per-page anchors on the sections
    expect(html).toContain('<section id="page-1" class="export-cover">');
    expect(html).toContain('<section id="page-2" class="export-fold-section">');
    // drawer entries in order, labels from the pages' own titles, cover
    // without a number, pages numbered like the editor's navigator
    expect(
      html.match(/<a class="toc-item is-cover" href="#page-1" title="Мой блокнот"><span class="toc-numb"><\/span><span class="toc-header">Мой блокнот/),
    ).toBeTruthy();
    expect(
      html.match(/<a class="toc-item" href="#page-2" title="Page two"><span class="toc-numb">1<\/span><span class="toc-header">Page two/),
    ).toBeTruthy();
    expect(html.indexOf('href="#page-1"')).toBeLessThan(
      html.indexOf('href="#page-2"'),
    );
    // toggle + drawer + its script are all on the page
    expect(html).toContain('class="toc-toggle"');
    const drawer = new DOMParser().parseFromString(html, "text/html").querySelector("nav.toc-drawer.ins-notebook-drawer");
    expect(drawer).not.toBeNull();
    expect(html).toContain("classList.toggle");
  });

  it("escapes HTML-significant characters in contents labels", async () => {
    const { um } = makeUm();
    const page = um.notes().find((d) => d.order === 1)!;
    page.title = "A & B <c>";
    const { app, writes } = makeApp();
    await exportUmAsWebsite(
      app as never,
      makeFile(),
      um,
      "export",
      {},
    );

    const html = writes.get("export/Moj-bloknot/index.html") as string;
    expect(
      html.match(/<span class="toc-header">A &amp; B &lt;c&gt;<\/span>/),
    ).toBeTruthy();
    expect(html).toContain('title="A &amp; B &lt;c&gt;"');
  });

  it("labels pages without a first-line title by their number", async () => {
    const { um } = makeUm();
    const page = um.notes().find((d) => d.order === 1)!;
    // The page's first block carries no title (a diagram), so the
    // manifest title mirror stays empty and the drawer falls back to
    // the page number.
    um.setNoteContent(page.id, {
      type: "noteDoc",
      content: [{ type: "mermaid", attrs: { code: "graph TD" } }],
    });
    expect(page.title).toBe("");

    const { app, writes } = makeApp();
    await exportUmAsWebsite(
      app as never,
      makeFile(),
      um,
      "export",
      {},
    );

    const html = writes.get("export/Moj-bloknot/index.html") as string;
    // the editor's navigator look: "Untitled" muted-italic row
    expect(html).toContain('<a class="toc-item is-empty" href="#page-2"');
    expect(html).toContain('<span class="toc-header">Untitled</span>');
  });

  it("omits the drawer for a single-page notepad", async () => {
    const um = UmDocument.empty();
    const only = um.addNote(undefined, "Single page");
    // the doc's title node mirrors the descriptor title (the manifest
    // title is re-synced from the doc on load)
    um.setNoteContent(only.id, {
      type: "noteDoc",
      content: [
        {
          type: "noteTitle",
          content: [{ type: "text", text: "Single page" }],
        },
        { type: "noteSummary" },
        { type: "paragraph" },
      ],
    });

    const { app, writes } = makeApp();
    await exportUmAsWebsite(
      app as never,
      makeFile("Notes/Single page.um"),
      um,
      "export",
      {},
    );

    const html = writes.get("export/Single-page/index.html") as string;
    expect(html).toContain('<section id="page-1" class="export-cover">');
    expect(html).not.toContain("toc-toggle");
    expect(html).not.toContain("toc-drawer");
  });

  it("escapes the notepad title in the page meta (slug stays plain)", async () => {
    const um = UmDocument.empty();
    const only = um.addNote(undefined, "</title><script>alert(1)</script>");
    um.setNoteContent(only.id, {
      type: "noteDoc",
      content: [
        {
          type: "noteTitle",
          content: [{ type: "text", text: "</title><script>alert(1)</script>" }],
        },
        { type: "noteSummary" },
        { type: "paragraph" },
      ],
    });
    const page = um.addNote(only.id, "Page two");
    um.setNoteContent(page.id, plainPageDoc());

    const { app, writes } = makeApp();
    await exportUmAsWebsite(
      app as never,
      makeFile("Notes/x.um"),
      um,
      "export",
      {},
    );

    const html = writes.get(
      "export/--title--script-alert-1---script-/index.html",
    ) as string;
    expect(html).toBeTruthy();
    // the title landed as text, not as markup
    expect(html).toContain(
      "<title>&lt;/title&gt;&lt;script&gt;alert(1)&lt;/script&gt;</title>",
    );
    expect(html).not.toContain("<script>alert(1)");
  });

  it("writes image bytes from the snapshot taken before rendering", async () => {
    const { um } = makeUm();
    const asset = um.addAsset(
      TEXT_ENCODER.encode("png-bytes"),
      "pic.png",
      "image/png",
    );
    const page = um.notes().find((d) => d.order === 1)!;
    um.setNoteContent(page.id, {
      type: "noteDoc",
      content: [
        { type: "image", attrs: { data: { id: asset.id, filename: "pic.png" } } },
        // the diagram forces the postProcess await — without it the race
        // below never happens and the test proves nothing
        { type: "mermaid", attrs: { code: "graph TD" } },
      ],
    });

    const { app, writes } = makeApp();
    const pending = exportUmAsWebsite(app as never, makeFile(), um, "export");
    um.data.assets.delete(asset.id);
    await pending;

    const png = writes.get("export/Moj-bloknot/images/image-1.png");
    expect(Array.from(new Uint8Array(png as ArrayBuffer))).toEqual(
      Array.from(TEXT_ENCODER.encode("png-bytes")),
    );
  });

  it("anchors by manifest order: a skipped page does not renumber the rest", async () => {
    const { um } = makeUm();
    // the cover is from the future: unparseable, skipped entirely
    um.notes()[0]!.schema = "future-family";
    um.notes()[0]!.schemaVersion = 999;

    const page = um.notes().find((d) => d.order === 1)!;
    um.setNoteContent(page.id, plainPageDoc());
    // the last page starts with a diagram — no first-line title, so the
    // manifest mirror stays empty ("Untitled" row)
    const last = um.addNote(page.id, "");
    um.setNoteContent(last.id, {
      type: "noteDoc",
      content: [{ type: "mermaid", attrs: { code: "graph TD" } }],
    });

    const { app, writes } = makeApp();
    const result = await exportUmAsWebsite(
      app as never,
      makeFile(),
      um,
      "export",
      {},
    );

    expect(result.skippedPages).toBe(1);
    const html = writes.get("export/Moj-bloknot/index.html") as string;
    // the surviving pages keep their manifest-order anchors (page-2,
    // page-3) — not section positions (page-1, page-2): shared links
    // cannot drift
    expect(html).toContain('<section id="page-2" class="export-fold-section">');
    expect(html).toContain('<section id="page-3" class="export-fold-section">');
    expect(html).not.toContain('<section id="page-1" class="export-cover">');
    // gutter numbers are manifest orders, and no surviving row is
    // mistaken for the cover (no is-cover → no uppercase)
    expect(html).toContain('<a class="toc-item is-empty" href="#page-3"');
    expect(html).toContain('<span class="toc-numb">1</span><span class="toc-header">Page two</span>');
    expect(html).not.toContain("is-cover");
    const exported = new DOMParser().parseFromString(html, "text/html");
    expect(exported.querySelector("#page-3 .export-page__order")?.textContent).toBe("2");
    expect(exported.querySelector("#page-3 .export-page__meta")?.textContent).toContain("Empty");
    expect(exported.querySelector("#page-3 .export-page__label")?.classList.contains("is-empty")).toBe(true);
  });

  it("marks the cover row with is-cover", async () => {
    const { um } = makeUm();
    const { app, writes } = makeApp();
    await exportUmAsWebsite(
      app as never,
      makeFile(),
      um,
      "export",
      {},
    );

    const html = writes.get("export/Moj-bloknot/index.html") as string;
    expect(html).toContain('class="toc-item is-cover" href="#page-1"');
    expect(html).not.toContain('class="toc-item is-cover" href="#page-2"');
  });

  it("throws on an empty notepad", async () => {
    const { app } = makeApp();
    await expect(
      exportUmAsWebsite(
        app as never,
        makeFile(),
        UmDocument.empty(),
        "export",
        {},
      ),
    ).rejects.toThrow("no pages");
  });
});

describe("selected page website export", () => {
  const paragraph = (text: string): JSONContent => ({
    type: "paragraph",
    content: text ? [{ type: "text", text }] : [],
  });
  const image = (id: string): JSONContent => ({
    type: "image",
    attrs: { data: { id } },
  });

  it("isolates a collapsed plain page, its metadata, and shared assets from the cover", async () => {
    const { um, title, page } = makeUm();
    const shared = um.addAsset(
      TEXT_ENCODER.encode("shared"),
      "shared.png",
      "image/png",
    );
    const privateAsset = um.addAsset(
      TEXT_ENCODER.encode("private"),
      "private.png",
      "image/png",
    );
    um.setNoteContent(title.id, {
      type: "noteDoc",
      content: [
        paragraph("PRIVATE COVER"),
        image(privateAsset.id),
        image(shared.id),
      ],
    });
    um.setNoteContent(page.id, {
      type: "noteDoc",
      content: [paragraph("Fresh unsaved page"), image(shared.id)],
    });
    page.modifiedAt = 1790000000000;
    um.setExpanded(page.id, false);
    const { app, writes } = makeApp();
    const result = await exportUmAsWebsite(
      app as never,
      makeFile(),
      um,
      "export",
      { pageId: page.id },
    );
    const html = writes.get(`${result.folder}/index.html`) as string;
    expect(result.folder).toBe("export/page-exports/Fresh-unsaved-page");
    expect(html).toContain("<title>Fresh unsaved page</title>");
    expect(html).toContain('content="Fresh unsaved page"');
    expect(html).toContain(new Date(page.modifiedAt).toISOString());
    expect(html).not.toContain("PRIVATE COVER");
    expect(html).not.toContain('class="export-page"');
    expect(html.match(/<section[ >]/g)).toHaveLength(1);
    expect(
      [...writes.keys()].filter((key) => key.includes("/images/")),
    ).toHaveLength(1);
    expect(
      new TextDecoder().decode(
        writes.get(`${result.folder}/images/image-1.png`) as ArrayBuffer,
      ),
    ).toBe("shared");
  });

  it("exports the cover alone and uses the container mtime when the page has no stamp", async () => {
    const { um, title } = makeUm();
    delete title.modifiedAt;
    const { app, writes } = makeApp();
    const result = await exportUmAsWebsite(
      app as never,
      makeFile(),
      um,
      "export",
      { pageId: title.id },
    );
    const html = writes.get(`${result.folder}/index.html`) as string;
    expect(html).toContain("<title>Мой блокнот</title>");
    expect(html).not.toContain("Page two");
    expect(html).toContain(new Date(makeFile().stat.mtime).toISOString());
  });

  it("keeps equal/empty titles and different container paths separate and survives renaming", async () => {
    const { um, title, page } = makeUm();
    const { app, writes } = makeApp();
    for (const id of [title.id, page.id])
      um.setNoteContent(id, { type: "noteDoc", content: [paragraph("")] });
    const run = (id: string, file = makeFile()) =>
      exportUmAsWebsite(app as never, file, um, "export", {
        pageId: id,
      });
    const a = await run(title.id);
    const b = await run(page.id);
    const c = await run(page.id, makeFile("Other/Мой блокнот.um"));
    expect(new Set([a.folder, b.folder, c.folder]).size).toBe(3);
    expect(writes.get(`${b.folder}/index.html`)).toContain(
      "<title>Untitled</title>",
    );
    for (const id of [title.id, page.id]) {
      um.setNoteContent(id, { type: "noteDoc", content: [{ type: id === title.id ? "noteTitle" : "paragraph", content: [{ type: "text", text: "same title" }] }] });
    }
    const renamedTitle = await run(title.id);
    const renamedPage = await run(page.id);
    expect(renamedTitle.folder).toBe("export/page-exports/same-title-page-1");
    expect(renamedPage.folder).toBe("export/page-exports/same-title-page-2");
    expect((await run(page.id)).folder).toBe(renamedPage.folder);
    expect(
      (
        await exportUmAsWebsite(
          app as never,
          makeFile(),
          um,
          "export",
        )
      ).folder,
    ).not.toBe(b.folder);
  });

  it.each(["missing", "unsupported", "no-content"])(
    "rejects %s pages before writing",
    async (kind) => {
      const { um, page } = makeUm();
      if (kind === "unsupported") page.schemaVersion = 999;
      if (kind === "no-content") um.data.notes.delete(page.id);
      const { app, writes } = makeApp();
      await expect(
        exportUmAsWebsite(app as never, makeFile(), um, "export", {
          pageId: kind === "missing" ? "absent" : page.id,
        }),
      ).rejects.toThrow("missing or uses an unsupported version");
      expect(writes.size).toBe(0);
    },
  );

  it("uses a deep snapshot when the live document, descriptor and asset bytes change during await", async () => {
    const { um, page } = makeUm();
    const asset = um.addAsset(
      TEXT_ENCODER.encode("original"),
      "a.png",
      "image/png",
    );
    const doc = {
      type: "noteDoc",
      content: [
        paragraph("Original page"),
        { type: "mermaid", attrs: { code: "graph TD; A-->B" } },
        image(asset.id),
      ],
    };
    um.setNoteContent(page.id, doc);
    const { app, writes } = makeApp();
    const pending = exportUmAsWebsite(
      app as never,
      makeFile(),
      um,
      "export",
      {
        pageId: page.id,
      },
    );
    um.removeNote(page.id);
    doc.content[0] = paragraph("MUTATED");
    page.title = "MUTATED";
    um.data.assets.get(asset.id)!.fill(0);
    const result = await pending;
    const html = writes.get(`${result.folder}/index.html`) as string;
    expect(html).toContain("Original page");
    expect(html).not.toContain("MUTATED");
    expect(
      new TextDecoder().decode(
        writes.get(`${result.folder}/images/image-1.png`) as ArrayBuffer,
      ),
    ).toBe("original");
  });

  it("removes only previously owned obsolete assets on repeat export", async () => {
    const { um, page } = makeUm();
    const asset = um.addAsset(
      TEXT_ENCODER.encode("old"),
      "old.png",
      "image/png",
    );
    um.setNoteContent(page.id, {
      type: "noteDoc",
      content: [
        paragraph("Stable title"),
        image(asset.id),
        { type: "mermaid", attrs: { code: "graph TD; A-->B" } },
      ],
    });
    const { app, writes } = makeApp();
    const run = () =>
      exportUmAsWebsite(app as never, makeFile(), um, "export", {
        pageId: page.id,
      });
    const first = await run();
    writes.set(`${first.folder}/images/user.png`, "keep");
    writes.set("export/outside.png", "keep");
    const ownershipPath = `${first.folder}/.inscriptum-export.json`;
    const owned = JSON.parse(writes.get(ownershipPath) as string);
    writes.set(
      ownershipPath,
      JSON.stringify([...owned, "../../outside.png", "images/user.png"]),
    );
    um.setNoteContent(page.id, {
      type: "noteDoc",
      content: [paragraph("Stable title"), paragraph("Now no images")],
    });
    expect((await run()).folder).toBe(first.folder);
    expect(writes.has(`${first.folder}/images/image-1.png`)).toBe(false);
    expect(writes.has(`${first.folder}/images/diagram-1.svg`)).toBe(false);
    expect(writes.get(`${first.folder}/images/user.png`)).toBe("keep");
    expect(writes.get("export/outside.png")).toBe("keep");
  });
});

describe("export resource and concurrency regressions", () => {
  function deferred() {
    let resolve!: () => void;
    const promise = new Promise<void>((done) => { resolve = done; });
    return { promise, resolve };
  }
  const paragraph = (text: string): JSONContent => ({
    type: "paragraph", content: [{ type: "text", text }],
  });
  const image = (id: string): JSONContent => ({
    type: "image", attrs: { data: { id } },
  });

  it("does not copy unrelated bytes for a text-only page, and deduplicates shared images", async () => {
    const { um, title, page } = makeUm();
    const unrelated = um.addAsset(TEXT_ENCODER.encode("private"), "private.png", "image/png");
    const shared = um.addAsset(TEXT_ENCODER.encode("shared"), "shared.png", "image/png");
    um.setNoteContent(title.id, { type: "noteDoc", content: [image(unrelated.id), image(shared.id)] });
    const unrelatedSlice = vi.spyOn(um.data.assets.get(unrelated.id)!, "slice");
    const sharedSlice = vi.spyOn(um.data.assets.get(shared.id)!, "slice");
    const { app } = makeApp();
    await exportUmAsWebsite(app as never, makeFile(), um, "export", { pageId: page.id });
    expect(unrelatedSlice).not.toHaveBeenCalled();
    expect(sharedSlice).not.toHaveBeenCalled();
    um.setNoteContent(page.id, { type: "noteDoc", content: [image(shared.id), image(shared.id)] });
    await exportUmAsWebsite(app as never, makeFile(), um, "export", { pageId: page.id });
    expect(unrelatedSlice).not.toHaveBeenCalled();
    expect(sharedSlice).toHaveBeenCalledTimes(1);
  });

  it("keeps concurrent exports consistent through ownership cleanup", async () => {
    const { um, page } = makeUm();
    const asset = um.addAsset(TEXT_ENCODER.encode("new picture"), "new.png", "image/png");
    um.setNoteContent(page.id, { type: "noteDoc", content: [paragraph("Old page")] });
    const { app, writes } = makeApp();
    const adapter = (app as { vault: { adapter: { write: (path: string, data: string) => Promise<void> } } }).vault.adapter;
    const originalWrite = adapter.write;
    const entered = deferred();
    const release = deferred();
    let paused = false;
    adapter.write = async (path, data) => {
      await originalWrite(path, data);
      if (!paused && path.endsWith("/main.css")) {
        paused = true;
        entered.resolve();
        await release.promise;
      }
    };
    const first = exportUmAsWebsite(app as never, makeFile(), um, "export", { pageId: page.id });
    await entered.promise;
    um.setNoteContent(page.id, { type: "noteDoc", content: [paragraph("Old page"), paragraph("New page"), image(asset.id)] });
    const second = exportUmAsWebsite(app as never, makeFile(), um, "export", { pageId: page.id });
    try {
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect([...writes.keys()].filter((path) => path.includes("/images/"))).toHaveLength(0);
    } finally {
      release.resolve();
    }
    const [, result] = await Promise.all([first, second]);
    const html = writes.get(`${result.folder}/index.html`) as string;
    expect(html).toContain("New page");
    expect(html).toContain('src="images/image-1.png"');
    expect(writes.has(`${result.folder}/images/image-1.png`)).toBe(true);
    expect(JSON.parse(writes.get(`${result.folder}/.inscriptum-export.json`) as string)).toEqual(["images/image-1.png"]);
  });

  it("lets another destination finish while one export is blocked", async () => {
    const { um, title, page } = makeUm();
    const { app } = makeApp();
    const adapter = (app as { vault: { adapter: { write: (path: string, data: string) => Promise<void> } } }).vault.adapter;
    const originalWrite = adapter.write;
    const entered = deferred();
    const release = deferred();
    let paused = false;
    adapter.write = async (path, data) => {
      if (!paused && path.endsWith("/index.html")) { paused = true; entered.resolve(); await release.promise; }
      await originalWrite(path, data);
    };
    const first = exportUmAsWebsite(app as never, makeFile(), um, "export", { pageId: page.id });
    await entered.promise;
    try {
      const other = await exportUmAsWebsite(app as never, makeFile(), um, "export", { pageId: title.id });
      expect(other.folder).toContain("/page-exports/");
    } finally {
      release.resolve();
      await first;
    }
  });

  it("does not poison the queue after a failed export", async () => {
    const { um, page } = makeUm();
    const { app, writes } = makeApp();
    const adapter = (app as { vault: { adapter: { write: ReturnType<typeof vi.fn> } } }).vault.adapter;
    adapter.write.mockRejectedValueOnce(new Error("disk full"));
    await expect(exportUmAsWebsite(app as never, makeFile(), um, "export", { pageId: page.id })).rejects.toThrow("disk full");
    const result = await exportUmAsWebsite(app as never, makeFile(), um, "export", { pageId: page.id });
    expect(writes.has(`${result.folder}/index.html`)).toBe(true);
  });
});

describe("notepad exports with linked vault images", () => {
  const image = (id: string): JSONContent => ({ type: "image", attrs: { data: { id } } });

  it("includes all seven packed and six linked images of the selected page", async () => {
    const { um, page } = makeUm();
    const packed = Array.from({ length: 7 }, (_, i) => um.addAsset(TEXT_ENCODER.encode(`packed-${i}`), `${i}.png`, "image/png"));
    const linked = Array.from({ length: 6 }, (_, i) => new TFile(`article/image-${i}.png`));
    um.setNoteContent(page.id, { type: "noteDoc", content: [...packed.map(a => image(a.id)), ...linked.map(f => image(f.path))] });
    const { app, writes } = makeApp();
    const vault = (app as { vault: { getAbstractFileByPath: ReturnType<typeof vi.fn>; readBinary: ReturnType<typeof vi.fn> } }).vault;
    vault.getAbstractFileByPath.mockImplementation((path: string) => linked.find(file => file.path === path) ?? null);
    vault.readBinary.mockImplementation(async (file: TFile) => TEXT_ENCODER.encode(file.path).buffer);
    const result = await exportUmAsWebsite(app as never, makeFile(), um, "export", { pageId: page.id });
    expect(result.missingImages).toEqual([]);
    const html = writes.get(`${result.folder}/index.html`) as string;
    expect(html.match(/<img /g)).toHaveLength(13);
    expect([...writes.keys()].filter(path => path.includes("/images/"))).toHaveLength(13);
    expect(vault.readBinary).toHaveBeenCalledTimes(6);
    expect(new TextDecoder().decode(writes.get(`${result.folder}/images/image-8.png`) as ArrayBuffer)).toBe(linked[0].path);
  });

  it("deduplicates linked images and snapshots them before writing", async () => {
    const { um, title, page } = makeUm();
    const linked = new TFile("article/image.png");
    const privateFile = new TFile("article/private.png");
    um.setNoteContent(title.id, { type: "noteDoc", content: [image(privateFile.path)] });
    um.setNoteContent(page.id, { type: "noteDoc", content: [image(linked.path), image(linked.path), { type: "mermaid", attrs: { code: "graph TD; A-->B" } }] });
    const { app, writes } = makeApp();
    const vault = (app as { vault: { getAbstractFileByPath: ReturnType<typeof vi.fn>; readBinary: ReturnType<typeof vi.fn> } }).vault;
    const source = TEXT_ENCODER.encode("snapshot");
    vault.getAbstractFileByPath.mockImplementation((path: string) => path === linked.path ? linked : privateFile);
    vault.readBinary.mockResolvedValue(source.buffer);
    const adapter = (app as { vault: { adapter: { write: ReturnType<typeof vi.fn> } } }).vault.adapter;
    adapter.write.mockImplementation(async (path: string, data: string) => {
      source.fill(0);
      linked.path = "renamed.png";
      um.removeNote(page.id);
      writes.set(path, data);
    });
    const result = await exportUmAsWebsite(app as never, makeFile(), um, "export", { pageId: page.id });
    expect(vault.readBinary).toHaveBeenCalledTimes(1);
    expect(new TextDecoder().decode(writes.get(`${result.folder}/images/image-1.png`) as ArrayBuffer)).toBe("snapshot");
    expect([...writes.keys()].some(path => path.includes("private"))).toBe(false);
  });

  it("rejects non-images, missing packed IDs and failed vault reads without copying other files", async () => {
    const { um, page } = makeUm();
    const note = new TFile("secret.note");
    const unreadable = new TFile("unreadable.png");
    const absentId = "01M7JNNM19C4D6ZB5MNQ9Z3RCA";
    um.setNoteContent(page.id, { type: "noteDoc", content: [image(note.path), image(unreadable.path), image("missing.png"), image(absentId)] });
    const { app, writes } = makeApp();
    const vault = (app as { vault: { getAbstractFileByPath: ReturnType<typeof vi.fn>; readBinary: ReturnType<typeof vi.fn> } }).vault;
    vault.getAbstractFileByPath.mockImplementation((path: string) => path === note.path ? note : path === unreadable.path ? unreadable : null);
    vault.readBinary.mockRejectedValue(new Error("unavailable"));
    const result = await exportUmAsWebsite(app as never, makeFile(), um, "export", { pageId: page.id });
    expect(result.missingImages).toEqual([note.path, unreadable.path, "missing.png", absentId]);
    expect(vault.getAbstractFileByPath).not.toHaveBeenCalledWith(absentId);
    expect(vault.readBinary).toHaveBeenCalledTimes(1);
    expect([...writes.keys()].filter(path => path.includes("/images/"))).toHaveLength(0);
  });
});

describe("readable page export folders", () => {
  const doc = (title: string): JSONContent => ({ type: "noteDoc", content: [{ type: "paragraph", content: [{ type: "text", text: title }] }] });

  it("uses the same title transliteration as note exports", async () => {
    const { um, page } = makeUm();
    um.setNoteContent(page.id, doc("Моя инструкция"));
    const { app } = makeApp();
    const result = await exportUmAsWebsite(app as never, makeFile(), um, "export", { pageId: page.id });
    expect(result.folder).toBe("export/page-exports/Moya-instrukcziya");
    expect((await exportUmAsWebsite(app as never, makeFile(), um, "export", { pageId: page.id })).folder).toBe(result.folder);
  });

  it("numbers collisions after transliteration, including literal numbered titles", async () => {
    const { um, page } = makeUm();
    um.setNoteContent(page.id, doc("Plan?"));
    const sibling = um.addNote(page.id, "Plan!");
    um.setNoteContent(sibling.id, doc("Plan!"));
    const literal = um.addNote(sibling.id, "Plan--page-3");
    um.setNoteContent(literal.id, doc("Plan--page-3"));
    const { app } = makeApp();
    const results = await Promise.all([page, sibling, literal].map(p => exportUmAsWebsite(app as never, makeFile(), um, "export", { pageId: p.id })));
    expect(results[0].folder).toBe("export/page-exports/Plan--page-2");
    expect(results[1].folder).toBe("export/page-exports/Plan--page-3");
    expect(results[2].folder).toBe("export/page-exports/Plan--page-3-2");
    expect(new Set(results.map(r => r.folder.toLowerCase())).size).toBe(3);
  });

  it("does not overwrite unrelated folders and preserves ownership across containers", async () => {
    const { um, page } = makeUm();
    um.setNoteContent(page.id, doc("Plan"));
    const { app, writes } = makeApp();
    await (app as { vault: { createFolder: (path: string) => Promise<void> } }).vault.createFolder("export/page-exports/Plan");
    writes.set("export/page-exports/Plan/index.html", "user content");
    const run = (path: string) => exportUmAsWebsite(app as never, makeFile(path), um, "export", { pageId: page.id });
    const results = await Promise.all([run("A/Notebook.um"), run("B/Notebook.um")]);
    expect(results.map(r => r.folder).sort()).toEqual(["export/page-exports/Plan-Notebook", "export/page-exports/Plan-Notebook-2"]);
    expect((await run("A/Notebook.um")).folder).toBe(results[0].folder);
    expect((await run("B/Notebook.um")).folder).toBe(results[1].folder);
    expect(writes.get("export/page-exports/Plan/index.html")).toBe("user content");
  });

  it("creates readable new names on rename without changing another page's export", async () => {
    const { um, page } = makeUm();
    um.setNoteContent(page.id, doc("Before"));
    const { app, writes } = makeApp();
    const before = await exportUmAsWebsite(app as never, makeFile(), um, "export", { pageId: page.id });
    const original = writes.get(`${before.folder}/index.html`);
    um.setNoteContent(page.id, doc("After"));
    const after = await exportUmAsWebsite(app as never, makeFile(), um, "export", { pageId: page.id });
    expect(after.folder).toBe("export/page-exports/After");
    expect(writes.get(`${before.folder}/index.html`)).toBe(original);
  });
});

describe("case-insensitive export destinations", () => {
  it("serializes a case-only page rename that resolves to the same physical folder", async () => {
    const { um, page } = makeUm();
    const paragraph = (text: string): JSONContent => ({ type: "paragraph", content: [{ type: "text", text }] });
    um.setNoteContent(page.id, { type: "noteDoc", content: [paragraph("Plan")] });
    const { app, writes } = makeApp(true);
    const adapter = (app as { vault: { adapter: { write: (path: string, data: string) => Promise<void> } } }).vault.adapter;
    let enter!: () => void, release!: () => void;
    const entered = new Promise<void>(resolve => { enter = resolve; });
    const gate = new Promise<void>(resolve => { release = resolve; });
    const original = adapter.write;
    let paused = false;
    adapter.write = async (path, data) => {
      await original(path, data);
      if (!paused && path.endsWith("/main.css")) { paused = true; enter(); await gate; }
    };
    const first = exportUmAsWebsite(app as never, makeFile(), um, "export", { pageId: page.id });
    await entered;
    const asset = um.addAsset(TEXT_ENCODER.encode("picture"), "image.png", "image/png");
    um.setNoteContent(page.id, { type: "noteDoc", content: [paragraph("plan"), { type: "image", attrs: { data: { id: asset.id } } }] });
    const second = exportUmAsWebsite(app as never, makeFile(), um, "export", { pageId: page.id });
    try {
      await new Promise(resolve => setTimeout(resolve, 20));
      expect([...writes.keys()].filter(path => path.includes("/images/"))).toHaveLength(0);
    } finally { release(); }
    const [, result] = await Promise.all([first, second]);
    expect(result.folder.toLowerCase()).toBe("export/page-exports/plan");
    expect(writes.has("export/page-exports/plan/images/image-1.png")).toBe(true);
    expect(writes.get("export/page-exports/plan/index.html")).toContain('src="images/image-1.png"');
  });
});

describe("portable and private page export folders", () => {
  const doc = (text: string): JSONContent => ({ type: "noteDoc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] });

  it.each(["CON", "con", "PRN", "AUX", "NUL", "COM1", "com9", "LPT1", "lpt9"])("prefixes the Windows-reserved title %s", async (title) => {
    const { um, page } = makeUm();
    um.setNoteContent(page.id, doc(title));
    const { app } = makeApp();
    const result = await exportUmAsWebsite(app as never, makeFile(), um, "export", { pageId: page.id });
    expect(result.folder).toBe(`export/page-exports/page-${title}`);
  });

  it.each(["COM0", "COM10", "LPT0", "LPT10", "CONsole"])("leaves the valid title %s readable", async (title) => {
    const { um, page } = makeUm();
    um.setNoteContent(page.id, doc(title));
    const { app } = makeApp();
    const result = await exportUmAsWebsite(app as never, makeFile(), um, "export", { pageId: page.id });
    expect(result.folder).toBe(`export/page-exports/${title}`);
  });

  it("stores opaque ownership and reuses the same private-source destination", async () => {
    const { um, page } = makeUm();
    um.setNoteContent(page.id, doc("Public page"));
    const { app, writes } = makeApp();
    const file = makeFile("Private/Clients/Secret Notebook.um");
    const result = await exportUmAsWebsite(app as never, file, um, "export", { pageId: page.id });
    const marker = writes.get(`${result.folder}/.inscriptum-page.json`) as string;
    expect(JSON.parse(marker)).toEqual({ version: 1, owner: expect.stringMatching(/^[a-f0-9]{64}$/) });
    expect(marker).not.toContain("Private");
    expect(marker).not.toContain("Clients");
    expect(marker).not.toContain("Secret");
    expect(marker).not.toContain(page.id);
    expect((await exportUmAsWebsite(app as never, file, um, "export", { pageId: page.id })).folder).toBe(result.folder);
    const other = await exportUmAsWebsite(app as never, makeFile("Other/Secret Notebook.um"), um, "export", { pageId: page.id });
    expect(other.folder).not.toBe(result.folder);
  });

  it("upgrades an owned legacy marker in place but leaves a foreign legacy marker untouched", async () => {
    const { um, page } = makeUm();
    um.setNoteContent(page.id, doc("Public page"));
    const { app, writes } = makeApp();
    const folder = "export/page-exports/Public-page";
    await (app as { vault: { createFolder: (path: string) => Promise<void> } }).vault.createFolder(folder);
    const file = makeFile("Private/Secret Notebook.um");
    const legacy = JSON.stringify({ source: file.path, pageId: page.id });
    writes.set(`${folder}/.inscriptum-page.json`, legacy);
    const foreign = await exportUmAsWebsite(app as never, makeFile("Other.um"), um, "export", { pageId: page.id });
    expect(foreign.folder).not.toBe(folder);
    expect(writes.get(`${folder}/.inscriptum-page.json`)).toBe(legacy);
    const owned = await exportUmAsWebsite(app as never, file, um, "export", { pageId: page.id });
    expect(owned.folder).toBe(folder);
    const marker = writes.get(`${folder}/.inscriptum-page.json`) as string;
    expect(JSON.parse(marker)).toEqual({ version: 1, owner: expect.stringMatching(/^[a-f0-9]{64}$/) });
    expect(marker).not.toContain("Private");
    expect(marker).not.toContain("source");
  });
});

it.runIf(process.env.INSUM_EXPORT_CLI)("matches the installed CLI notebook layout and stylesheet", async () => {
  const { execFileSync } = await import("node:child_process");
  const { mkdtempSync, writeFileSync, readFileSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const root = mkdtempSync(join(tmpdir(), "export-parity-"));
  const { um, page } = makeUm();
  const asset = um.addAsset(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64"), "pic.png", "image/png");
  const doc = plainPageDoc();
  doc.content!.push(
    { type: "table", content: [{ type: "tableRow", content: [{ type: "tableCell", content: [{ type: "paragraph", content: [{ type: "text", text: "Cell" }] }] }] }] },
    { type: "image", attrs: { data: { id: asset.id, filename: "pic.png" } } },
    { type: "mermaid", attrs: { code: "graph TD\nA-->B", align: "center" } },
  );
  um.setNoteContent(page.id, doc);
  const file = join(root, "sample.um");
  writeFileSync(file, um.serialize());
  const { app, writes } = makeApp();
  const { folder } = await exportUmAsWebsite(app as never, makeFile(), um, "export");
  const local = writes.get(folder + "/index.html") as string;
  writeFileSync(join(root, "plugin.html"), local);
  writeFileSync(join(root, "main.css"), writes.get(folder + "/main.css") as string);
  console.log("Parity artifacts", root);
  execFileSync(process.env.INSUM_EXPORT_CLI!, ["export", "html", file, join(root, "cli")]);
  const layout = (html: string) => {
    const dom = new DOMParser().parseFromString(html, "text/html");
    expect(dom.querySelectorAll("details.export-page[open]")).toHaveLength(1);
    dom.querySelectorAll(".export-page__meta").forEach(el => el.remove());
    const image = dom.querySelector("article img")!;
    expect(image.getAttribute("src")).toMatch(/^images\/.*\.png$/);
    image.setAttribute("src", "normalized.png");
    return [dom.querySelector("article")!.outerHTML, dom.querySelector(".toc-drawer")!.outerHTML];
  };
  expect(layout(readFileSync(join(root, "cli/index.html"), "utf8"))).toEqual(layout(local));
  expect(readFileSync(join(root, "cli/main.css"), "utf8")).toBe(writes.get(folder + "/main.css"));
});

it.each(["note", "notebook", "page"])("freezes the %s palette and copies the original theme bytes", async mode => {
  const { exportNoteAsWebsite } = await import("../../src/export/exportWebsite");
  const { app, writes } = makeApp();
  const host = app as { vault: { configDir: string; adapter: { readBinary: (path: string) => Promise<ArrayBuffer> } }; customCss: { theme: string } };
  host.customCss = { theme: "Example" };
  host.vault.configDir = ".custom";
  const bytes = new Uint8Array([239, 187, 191, 47, 42, 42, 47, 13, 10]).buffer;
  const read = vi.fn(async () => bytes);
  host.vault.adapter.readBinary = read;
  const { um, page } = makeUm();
  document.body.classList.add("theme-dark");
  try {
    const pending = mode === "note"
      ? exportNoteAsWebsite(app as never, makeFile("Test.note"), titlePageDoc(), "export")
      : exportUmAsWebsite(app as never, makeFile(), um, "export", mode === "page" ? { pageId: page.id } : {});
    host.customCss.theme = "Other";
    document.body.classList.remove("theme-dark");
    const { folder } = await pending;
    expect(read).toHaveBeenCalledWith(".custom/themes/Example/theme.css");
    expect(writes.get(folder + "/theme.css")).toEqual(bytes);
    const html = writes.get(folder + "/index.html") as string;
    expect(html).toContain('<body class="theme-dark has-theme">');
    expect(html).toMatch(/href="main.css"[^>]*>\s*<link href="theme.css"/);
    expect(html).not.toMatch(/contenteditable|ProseMirror|resize-handle/);
  } finally {
    document.body.classList.remove("theme-dark");
  }
});
