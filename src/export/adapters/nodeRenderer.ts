/**
 * The Node renderer: converts `.um` page data into the same standalone site
 * HTML the plugin writes, without an Obsidian installation — the entry point
 * the insum CLI kit runs (see DEVELOPMENT/insum/publication-architecture.um
 * and issue export-node-renderer).
 *
 * Everything user-facing is the shared export core (`exportDocument`): the
 * same Texto serialization, the same trusted page template, the same
 * Mermaid model (source preserved in the page, rendered by the reader's
 * browser from the pinned CDN with a readable-source fallback — never
 * generated in Node). Trusted scripts and configuration come only from this
 * build; the input carries pages, metadata and image payloads, never code.
 *
 * Differences from the plugin host, both required by the threat model: the
 * payloads arrive from `.um` containers rather than a documented-trust
 * vault, so user SVG files are sanitized before shipping (active content
 * and non-fragment references stripped; an SVG that cannot be sanitized is
 * dropped with a diagnostic instead of being emitted as if safe), and an
 * unsupported node type fails the whole export with a precise error instead
 * of silently dropping content.
 */

import { Buffer } from "node:buffer";
import createDOMPurify from "dompurify";
import { JSDOM } from "jsdom";
import type { JSONContent } from "../../texto/core/@types";
import type { Schema } from "prosemirror-model";
import {
  createExportNameAllocator,
  EXPORT_NOTE_CSS,
  imageBaseName,
  IMAGE_EXTENSIONS,
  type ExportNameAllocator,
} from "../siteFiles";
import { scrubStyleCss } from "../styleScrub";

/** The heavy serialization pipeline (Texto extensions, ProseMirror, the
 *  export core). Imported lazily AFTER the jsdom globals are installed:
 *  the extension graph runs browser-oriented module code (lit-html reads
 *  `window` at load), so it must not execute while the bundle is merely
 *  being imported in Node. */
interface Pipeline {
  exportDocument: typeof import("../core").exportDocument;
  getSchema: typeof import("../../texto/core/helpers/getSchema").getSchema;
  getExportExtensions: typeof import("../extensions").getExportExtensions;
}
let pipelinePromise: Promise<Pipeline> | null = null;
function loadPipeline(): Promise<Pipeline> {
  pipelinePromise ??= Promise.all([
    import("../core"),
    import("../../texto/core/helpers/getSchema"),
    import("../extensions"),
  ]).then(([core, schemaModule, extensionsModule]) => ({
    exportDocument: core.exportDocument,
    getSchema: schemaModule.getSchema,
    getExportExtensions: extensionsModule.getExportExtensions,
  }));
  return pipelinePromise;
}

/** Versioned input contract: pages, metadata and image payloads (base64).
 *  A mismatching `contract` is rejected before anything runs. */
export const NODE_RENDERER_INPUT_CONTRACT = "inscriptum.node-renderer/input@1";
/** Versioned output contract: html, files to write, warnings and stats. */
export const NODE_RENDERER_OUTPUT_CONTRACT = "inscriptum.node-renderer/output@1";

export interface NodeRendererInputImage {
  /** The resource id a document references (the vault path an image node
   *  carries in its data.id). */
  id: string;
  /** File bytes, base64. */
  data: string;
}

/** Served MIME types derive from the file extension only: the payload is
 *  untrusted input, so an input-provided MIME can never widen it. */

export interface NodeRendererInputPage {
  document: JSONContent | null;
  order: number;
  title: string;
  openable?: boolean;
  foldMetadata?: { date: string; timestamp: string; words: string };
}

export interface NodeRendererInput {
  contract: string;
  title: string;
  created: string;
  modified: string;
  pages: NodeRendererInputPage[];
  images?: NodeRendererInputImage[];
  options?: {
    foldPages?: boolean;
    showContents?: boolean;
    includeSectionIds?: boolean;
  };
}

export interface NodeRendererOutputFile {
  /** Path relative to the site root (`index.html`, `note.css`,
   *  `images/<name>`). */
  name: string;
  mime: string;
  /** File bytes, base64. */
  data: string;
  /** Set for user SVG files this renderer transformed before shipping. */
  sanitized?: boolean;
}

export interface NodeRendererWarning {
  code: "image-missing" | "svg-unsafe";
  /** The resource id the warning is about. */
  id?: string;
  message: string;
}

export interface NodeRendererOutput {
  contract: string;
  html: string;
  files: NodeRendererOutputFile[];
  warnings: NodeRendererWarning[];
  stats: {
    pages: number;
    skippedPages: number;
    imageFiles: number;
    missingImages: number;
    /** Attachment blocks removed from the pages (by design: attachments are
     *  vault binaries a published page cannot reference). Surfaced so the
     *  removal is a reported fact, not a silent loss. */
    removedAttachments: number;
  };
}

/** An export stopped because the document uses a node or mark the export
 *  schema does not know. The CLI maps this to its unsupported-input exit;
 *  nothing from the page is silently dropped. */
export class UnsupportedNodeError extends Error {
  /** Machine-readable discriminator for the calling CLI. */
  readonly code = "unsupported-node";
  constructor(
    readonly nodeType: string,
    readonly pageTitle: string,
    readonly pageOrder: number,
  ) {
    super(
      `Unsupported document node "${nodeType}" on page ${pageOrder + 1}` +
        (pageTitle ? ` ("${pageTitle}")` : "") +
        " — the export stopped instead of dropping content. Update the renderer or fix the document.",
    );
    this.name = "UnsupportedNodeError";
  }
}

const MIME_BY_EXTENSION: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  svg: "image/svg+xml",
  bmp: "image/bmp",
  avif: "image/avif",
};

function extensionOf(vaultPath: string): string {
  const slash = vaultPath.lastIndexOf("/");
  const base = slash >= 0 ? vaultPath.slice(slash + 1) : vaultPath;
  const dot = base.lastIndexOf(".");
  return dot > 0 ? base.slice(dot + 1).toLowerCase() : "";
}

function encodeBase64(text: string): string {
  return Buffer.from(text, "utf8").toString("base64");
}

function decodeBase64(data: string): string {
  return Buffer.from(data, "base64").toString("utf8");
}

/**
 * Walks the page's stored JSON and rejects any node or mark the export
 * schema does not declare. ProseMirror's own fromJSON would throw later,
 * but the walk reports the exact page and type instead of a bare
 * RangeError, and keeps the guarantee explicit: nothing silently drops.
 */
function assertDocumentSupported(
  schema: Schema,
  doc: JSONContent | null,
  page: NodeRendererInputPage,
): void {
  const nodeTypes = schema.spec.nodes;
  const markTypes = schema.spec.marks;
  const visit = (node: JSONContent | null | undefined): void => {
    if (node == null) return;
    if (typeof node.type === "string" && nodeTypes.get(node.type) == null) {
      throw new UnsupportedNodeError(node.type, page.title, page.order);
    }
    for (const mark of node.marks ?? []) {
      if (typeof mark.type === "string" && markTypes.get(mark.type) == null) {
        throw new UnsupportedNodeError(mark.type, page.title, page.order);
      }
    }
    for (const child of node.content ?? []) visit(child);
  };
  visit(doc);
}

/**
 * Hygiene pass mirroring the export runner's handling of a rendered SVG:
 * the DOMPurify SVG profile removes active content, then references that
 * leave the document (href/xlink:href not starting with `#`), presentation
 * attributes carrying url()/@/backslash values (except internal
 * `url(#anchor)` marker references) and style-element text go through the
 * shared style scrub (scrubStyleCss, also embedded into the browser runner),
 * so a sanitized file makes no external requests even when referenced
 * directly. The root svg element is part of the pass. Returns null when the
 * payload is not an SVG document at all.
 */
function sanitizeUserSvg(svgText: string, purify: ReturnType<typeof createDOMPurify>): string | null {
  let clean: string;
  try {
    clean = purify.sanitize(svgText, {
      USE_PROFILES: { svg: true, svgFilters: true },
      FORBID_TAGS: ["foreignObject", "image", "a", "script"],
    });
  } catch {
    return null;
  }
  let dom: JSDOM;
  try {
    dom = new JSDOM(clean, { contentType: "image/svg+xml" });
  } catch {
    // JSDOM throws on malformed XML — not an SVG document, drop it.
    return null;
  }
  const svg = dom.window.document.querySelector("svg");
  if (svg == null) return null;
  for (const el of [svg, ...Array.from(svg.querySelectorAll("*"))]) {
    for (const attr of Array.from(el.attributes as ArrayLike<Attr>)) {
      if ((attr.name === "href" || attr.name === "xlink:href") && !attr.value.startsWith("#")) {
        el.removeAttribute(attr.name);
        continue;
      }
      if (
        /^(?:style|fill|stroke|filter|clip-path|mask|marker-start|marker-mid|marker-end)$/i.test(attr.name) &&
        /url\s*\(|@|\\/i.test(attr.value) &&
        !/^url\(\s*#[a-z0-9_-]+\s*\)$/i.test(attr.value)
      ) {
        el.removeAttribute(attr.name);
      }
    }
  }
  for (const style of svg.querySelectorAll("style")) {
    const css = scrubStyleCss(style.textContent ?? "");
    if (css.trim()) style.textContent = css; else style.remove();
  }
  return new dom.window.XMLSerializer().serializeToString(svg);
}

/**
 * Names the serialization stack reads off the ambient global object: at
 * import time (lit-html reads `window`, the lit element factories read
 * `HTMLElement`) and during rendering (ProseMirror renderHTML helpers, the
 * post-process DOMParser). Everything the jsdom window provides is copied
 * onto globalThis for the duration of a render and restored afterwards.
 */
const BROWSER_GLOBAL_NAMES = [
  "window",
  "document",
  "DOMParser",
  "XMLSerializer",
  "HTMLElement",
  "HTMLInputElement",
  "HTMLTextAreaElement",
  "Element",
  "SVGElement",
  "Node",
  "Text",
  "Comment",
  "DocumentFragment",
  "Document",
  "DocumentType",
  "Attr",
  "NamedNodeMap",
  "NodeFilter",
  "NodeList",
  "HTMLCollection",
  "HTMLTemplateElement",
  "HTMLAnchorElement",
  "HTMLImageElement",
  "SVGGraphicsElement",
  "CSSStyleSheet",
  "Range",
  "customElements",
  "Event",
  "CustomEvent",
  "KeyboardEvent",
  "MouseEvent",
  "InputEvent",
  "UIEvent",
  "FocusEvent",
  "Blob",
  "File",
  "CSSStyleDeclaration",
  "MutationObserver",
  "getComputedStyle",
  "requestAnimationFrame",
  "cancelAnimationFrame",
  "navigator",
];

function installBrowserGlobals(window: JSDOM["window"]): () => void {
  const previous = new Map<string, PropertyDescriptor | undefined>();
  const setGlobal = (name: string, value: unknown): void => {
    // Some globals (Node's `navigator`) are getter-only accessors: plain
    // assignment throws, so every install goes through defineProperty and
    // the restore puts the exact original descriptor back.
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, name);
    previous.set(name, descriptor);
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  };
  for (const name of BROWSER_GLOBAL_NAMES) {
    const value = (window as unknown as Record<string, unknown>)[name];
    if (value === undefined) continue;
    setGlobal(name, value);
  }
  return () => {
    for (const [name, descriptor] of previous) {
      if (descriptor == null) {
        delete (globalThis as unknown as Record<string, unknown>)[name];
      } else {
        Object.defineProperty(globalThis, name, descriptor);
      }
    }
  };
}

/**
 * Renders the input into the site artifact set. Throws (without producing
 * output) on a wrong contract, an unsupported node, or an empty page set.
 *
 * SERIAL ONLY: the render binds the jsdom globals for its duration, so
 * concurrent calls would race on them. The CLI kit runs one export at a
 * time; do not call this from parallel workers without serializing them.
 */
export async function renderNodeExport(input: NodeRendererInput): Promise<NodeRendererOutput> {
  if (input?.contract !== NODE_RENDERER_INPUT_CONTRACT) {
    throw new Error(
      `Input contract mismatch: expected ${NODE_RENDERER_INPUT_CONTRACT}, got ${input?.contract ?? "none"}.`,
    );
  }
  if (!Array.isArray(input.pages) || input.pages.length === 0) {
    throw new Error("No pages to export");
  }

  const dom = new JSDOM("<!doctype html><html><body></body></html>", {
    url: "https://inscriptum.invalid/export",
  });
  const { window } = dom;
  const purify = createDOMPurify(window);
  // The Link extension mirrors href into title (the editor's hover tooltip);
  // DOMPurify drops a javascript: href but would keep that title copy, so a
  // dangerous scheme must not survive anywhere in the output.
  purify.addHook("afterSanitizeAttributes", (node) => {
    if (typeof (node as Element | null)?.tagName !== "string") return;
    const title = (node).getAttribute("title");
    if (title != null && /^\s*(?:javascript|vbscript|data)\s*:/i.test(title)) {
      (node).removeAttribute("title");
    }
  });
  // The serialization pipeline reaches for the ambient browser globals
  // (lit-html and the element factories at import time, ProseMirror
  // renderHTML helpers, the post-process DOMParser); bind the jsdom window
  // for the duration of the render and restore whatever was there before.
  const restoreGlobals = installBrowserGlobals(window);

  const warnings: NodeRendererWarning[] = [];
  try {
    const { exportDocument, getSchema, getExportExtensions } = await loadPipeline();
    const schema = getSchema(getExportExtensions());
    for (const page of input.pages) {
      assertDocumentSupported(schema, page.document, page);
    }

    // Image payloads resolve like the plugin's vault resolver: image
    // extensions only (a crafted document must not pull arbitrary payload
    // files into the site), same base names, shared namespace with diagrams.
    const allocator: ExportNameAllocator = createExportNameAllocator();
    const nameByPath = new Map<string, string>();
    const filesById = new Map<string, NodeRendererOutputFile>();
    for (const image of input.images ?? []) {
      if (filesById.has(image.id)) continue;
      const ext = extensionOf(image.id);
      const mime = MIME_BY_EXTENSION[ext];
      if (!IMAGE_EXTENSIONS.has(ext) || mime == null) continue;
      let file: NodeRendererOutputFile;
      if (ext === "svg") {
        // A .um payload is not a documented-trust vault: user SVG is
        // sanitized before it can ship, and an un-sanitizable file is
        // dropped with a diagnostic instead of being emitted as if safe.
        const sanitized = sanitizeUserSvg(decodeBase64(image.data), purify);
        if (sanitized == null) {
          warnings.push({
            code: "svg-unsafe",
            id: image.id,
            message: `Resource "${image.id}" is not a valid SVG document — it was dropped instead of being published as-is.`,
          });
          continue;
        }
        file = {
          name: "",
          mime,
          data: encodeBase64(sanitized),
          sanitized: true,
        };
      } else {
        file = { name: "", mime, data: image.data };
      }
      const base = imageBaseName(image.id);
      const dot = base.lastIndexOf(".");
      const bareName = allocator.allocate(dot > 0 ? base.slice(0, dot) : base, dot > 0 ? base.slice(dot) : "");
      file.name = `images/${bareName}`;
      // The core's post-processor builds `images/${name}` src attributes from
      // the bare name, exactly like the plugin's vault resolver.
      nameByPath.set(image.id, bareName);
      filesById.set(image.id, file);
    }

    const resolveImage = (vaultPath: string): string | null => nameByPath.get(vaultPath) ?? null;

    const result = await exportDocument(
      {
        title: input.title,
        created: input.created,
        modified: input.modified,
        pages: input.pages,
        foldPages: input.options?.foldPages,
        showContents: input.options?.showContents,
        includeSectionIds: input.options?.includeSectionIds,
      },
      {
        resolveImage,
        // No Mermaid rendering in Node: sources are preserved and rendered by
        // the reader's browser from the pinned CDN (see mermaidRuntime).
        sanitizeSection: (html) => purify.sanitize(html),
      },
    );

    for (const missing of result.missingImages) {
      // A payload rejected as unsafe already has its precise svg-unsafe
      // diagnostic; don't also claim it "has no payload".
      if (warnings.some((warning) => warning.code === "svg-unsafe" && warning.id === missing)) continue;
      warnings.push({
        code: "image-missing",
        id: missing,
        message: `Image "${missing}" has no payload in the input — its figure was dropped from the page.`,
      });
    }

    const files: NodeRendererOutputFile[] = [
      { name: "index.html", mime: "text/html; charset=utf-8", data: encodeBase64(result.html) },
      { name: "note.css", mime: "text/css; charset=utf-8", data: encodeBase64(EXPORT_NOTE_CSS) },
      ...filesById.values(),
    ];

    return {
      contract: NODE_RENDERER_OUTPUT_CONTRACT,
      html: result.html,
      files,
      warnings,
      stats: {
        pages: input.pages.length,
        skippedPages: result.skippedPages,
        imageFiles: filesById.size,
        missingImages: result.missingImages.length,
        removedAttachments: result.removedAttachments,
      },
    };
  } finally {
    restoreGlobals();
  }
}
