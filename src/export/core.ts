import type { ExportAppearance } from "./appearance";
import type { JSONContent } from "../texto/core/@types";
import { generateHTML } from "../texto/core/helpers/generateHTML";
import { getExportExtensions } from "./extensions";
import { postProcessForExport, type ExportDiagramFile, type RenderDiagram, type ResolveImageTarget } from "./postprocess";
import { escapeDescription, extractPreview } from "./preview";
import { buildPageHtml, type ExportPageMeta, type ExportTocEntry } from "./template";
import { MERMAID_CDN_INTEGRITY, MERMAID_CDN_URL, MERMAID_EXPORT_SCRIPT } from "./mermaidRuntime";

export interface ExportCorePage {
  document: JSONContent | null;
  openable?: boolean;
  order: number;
  title: string;
  foldMetadata?: { date: string; timestamp: string; words: string };
}

export interface ExportCoreInput {
  appearance?: ExportAppearance;
  title: string;
  created: string;
  modified: string;
  pages: ExportCorePage[];
  foldPages?: boolean;
  showContents?: boolean;
  includeSectionIds?: boolean;
}

export interface ExportCoreAdapters {
  resolveImage: ResolveImageTarget;
  renderDiagram?: RenderDiagram;
  nameDiagram?: (sequence: number) => string;
  sanitizeSection?: (html: string) => string;
  preserveDiagramSource?: boolean;
  trustedDiagramScript?: string;
}

export interface ExportCoreResult {
  html: string;
  images: string[];
  diagrams: ExportDiagramFile[];
  missingImages: string[];
  removedAttachments: number;
  droppedDiagrams: number;
  skippedPages: number;
}

// CONTRACT: input pages and image resolution are snapshots supplied by the host;
// callers handling untrusted documents must supply an appropriate sanitizer.
export async function exportDocument(
  input: ExportCoreInput,
  adapters: ExportCoreAdapters,
): Promise<ExportCoreResult> {
  if (input.pages.length === 0) throw new Error("No pages to export");
  const pages = input.pages.filter((page): page is ExportCorePage & { document: JSONContent } => page.openable !== false && page.document != null);
  const showContents = input.showContents ?? (input.foldPages &&
    (pages.length >= 2 || pages.some((page) => page.order > 0)));
  const skippedPages = input.pages.length - pages.length;
  const sections: string[] = [];
  const images = new Set<string>();
  const missingImages = new Set<string>();
  const diagrams: ExportDiagramFile[] = [];
  let removedAttachments = 0;
  let droppedDiagrams = 0;
  let preservedDiagrams = 0;
  for (const page of pages) {
    const content = generateHTML(page.document, getExportExtensions());
    const offset = diagrams.length;
    const result = await postProcessForExport(
      content,
      adapters.resolveImage,
      adapters.renderDiagram,
      (sequence) => adapters.nameDiagram?.(offset + sequence) ?? `diagram-${offset + sequence}.svg`,
      adapters.preserveDiagramSource ?? adapters.renderDiagram == null,
    );
    sections.push(adapters.sanitizeSection?.(result.html) ?? result.html);
    result.images.forEach((image) => images.add(image));
    result.missing.forEach((image) => missingImages.add(image));
    diagrams.push(...result.diagrams);
    removedAttachments += result.removedAttachments;
    droppedDiagrams += result.droppedDiagrams;
    preservedDiagrams += result.preservedDiagrams ?? 0;
  }
  const titleDoc = input.pages[0].openable === false ? null : input.pages[0].document;
  const preview = titleDoc == null ? null : extractPreview(titleDoc);
  const previewName = preview?.previewImageId == null ? null : adapters.resolveImage(preview.previewImageId);
  const sectionIds = pages.map((page) => `page-${page.order + 1}`);
  const toc: ExportTocEntry[] | undefined = showContents
    ? pages.map((page, index) => ({
        href: `#${sectionIds[index]}`,
        label: escapeDescription(page.title.trim() || "Untitled"),
        num: page.order > 0 ? String(page.order) : "",
        empty: !page.title.trim(),
      }))
    : undefined;
  const meta: ExportPageMeta = {
    palette: input.appearance?.palette,
    themeUnavailable: input.appearance?.themeUnavailable,
    themed: input.appearance?.theme != null,
    title: escapeDescription(input.title),
    description: preview?.description ?? "",
    previewImageSrc: previewName == null ? null : escapeDescription(`images/${previewName}`),
    created: escapeDescription(input.created),
    modified: escapeDescription(input.modified),
    sections,
    sectionIds: pages.length > 1 || input.foldPages || showContents || input.includeSectionIds ? sectionIds : undefined,
    toc,
    foldLabels: input.foldPages ? pages.map((page) => escapeDescription(page.title.trim() || "Untitled")) : undefined,
    foldMetadata: input.foldPages ? pages.map((page) => ({
      date: escapeDescription(page.foldMetadata?.date ?? ""),
      timestamp: escapeDescription(page.foldMetadata?.timestamp ?? ""),
      words: escapeDescription(page.foldMetadata?.words ?? ""),
      order: page.order,
      empty: !page.title.trim(),
    })) : undefined,
  };
  let html = buildPageHtml(meta);
  const diagramScript = adapters.trustedDiagramScript ?? MERMAID_EXPORT_SCRIPT;
  if (preservedDiagrams > 0) {
    if (/<\/script/i.test(diagramScript)) {
      throw new Error("Trusted diagram script contains an HTML closing script tag");
    }
    const cdn = adapters.trustedDiagramScript == null ? `<script src="${MERMAID_CDN_URL}" integrity="${MERMAID_CDN_INTEGRITY}" crossorigin="anonymous"></script>` : "";
    html = html.replace("</body>", () => `${cdn}<script>${diagramScript}</script></body>`);
  }
  return { html, images: [...images], diagrams, missingImages: [...missingImages], removedAttachments, droppedDiagrams, skippedPages };
}
