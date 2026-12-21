import { captureAppearance } from "./appearance";
import { Notice, normalizePath, TFile, type App } from "obsidian";

import type { JSONContent } from "../texto/core/@types";
import { extractNoteTitle } from "../storage/fileNaming";
import { titleToSlug } from "./slug";
import { exportDocument } from "./core";
import {
  createExportNameAllocator,
  EXPORT_NOTE_CSS,
  imageBaseName,
  IMAGE_EXTENSIONS,
  type ExportNameAllocator,
} from "./siteFiles";

export function getExportImageFile(app: App, vaultPath: string): TFile | null {
  const file = app.vault.getAbstractFileByPath(vaultPath);
  return file instanceof TFile &&
    IMAGE_EXTENSIONS.has(file.extension.toLowerCase())
    ? file
    : null;
}

/**
 * Assigns export file names to vault images: same source → same file,
 * different sources never collide (`name-2.png`). `resolveTarget` returns
 * null for images missing from the vault so their figures get dropped.
 * Only image FILES resolve: the incoming path comes from note data
 * (data-src), and a crafted note must not pull an arbitrary vault file
 * into the public site folder. Names are claimed in the shared allocator —
 * diagrams allocate theirs from the same namespace.
 */
export function createImageNameResolver(
  app: App,
  allocator: ExportNameAllocator = createExportNameAllocator(),
) {
  const nameByPath = new Map<string, string>();

  return (vaultPath: string): string | null => {
    const file = getExportImageFile(app, vaultPath);
    if (file == null) return null;

    const assigned = nameByPath.get(vaultPath);
    if (assigned != null) return assigned;

    const base = imageBaseName(vaultPath);
    const dot = base.lastIndexOf(".");
    const stem = dot > 0 ? base.slice(0, dot) : base;
    const ext = dot > 0 ? base.slice(dot) : "";

    const name = allocator.allocate(stem, ext);
    nameByPath.set(vaultPath, name);
    return name;
  };
}

/** Creates the folder path segment by segment (vault.createFolder throws
 *  when a segment already exists). */
async function ensureFolder(app: App, path: string): Promise<void> {
  const normalized = normalizePath(path);
  const segments = normalized.split("/").filter(Boolean);
  let current = "";
  for (const segment of segments) {
    current = current ? `${current}/${segment}` : segment;
    try {
      await app.vault.createFolder(current);
    } catch {
      // already exists
    }
  }
}

export interface ExportWebsiteResult {
  /** Vault path of the created export folder. */
  folder: string;
  /** Count of image nodes referencing files missing from the vault —
   *  their figures were dropped from the page. */
  missingImages: string[];
  /** Count of attachment blocks dropped from the page. */
  removedAttachments: number;
  /** Count of mermaid diagrams dropped from the page (render failed). */
  droppedDiagrams: number;
}

/**
 * Exports a note as a self-contained static page into the vault:
 *
 *   <exportFolder>/<slug>/index.html
 *   <exportFolder>/<slug>/main.css        (stylesheet with embedded fonts)
 *   <exportFolder>/<slug>/images/<file>   (relative references)
 *
 * Re-exporting the same note overwrites the folder's files in place.
 * Throws on serialization or write failure — the caller surfaces it.
 */
export async function exportNoteAsWebsite(
  app: App,
  file: TFile,
  doc: JSONContent,
  exportFolder: string,
): Promise<ExportWebsiteResult> {
  const snapshot = captureAppearance(app);
  const title = extractNoteTitle(doc).trim() || file.basename;
  // A title outside the Latin/Cyrillic maps (e.g. CJK) slugs down to
  // dashes only — fall back to a neutral name.
  const slug = titleToSlug(title).replace(/^-+$/g, "") || "note";

  const allocator = createExportNameAllocator();
  const resolveTarget = createImageNameResolver(app, allocator);
  const appearance = await snapshot;
  const mapped = await exportDocument({
    appearance,
    title,
    created: new Date(file.stat.ctime).toISOString(),
    modified: new Date(file.stat.mtime).toISOString(),
    pages: [{ document: doc, order: 0, title }],
  }, { resolveImage: resolveTarget });
  const pageHtml = mapped.html;

  const folder = normalizePath(`${exportFolder}/${slug}`);
  await ensureFolder(app, folder);
  if (appearance.theme) await app.vault.adapter.writeBinary(`${folder}/theme.css`, appearance.theme);
  await app.vault.adapter.write(`${folder}/index.html`, pageHtml);
  await app.vault.adapter.write(`${folder}/main.css`, EXPORT_NOTE_CSS);

  if (mapped.images.length > 0 || mapped.diagrams.length > 0) {
    const imagesFolder = `${folder}/images`;
    await ensureFolder(app, imagesFolder);
    for (const vaultPath of mapped.images) {
      const name = resolveTarget(vaultPath);
      if (name == null) continue;
      const data = await app.vault.adapter.readBinary(vaultPath);
      await app.vault.adapter.writeBinary(`${imagesFolder}/${name}`, data);
    }
    for (const diagram of mapped.diagrams) {
      await app.vault.adapter.write(
        `${imagesFolder}/${diagram.name}`,
        diagram.svg,
      );
    }
  }

  if (
    mapped.missingImages.length > 0 ||
    mapped.removedAttachments > 0 ||
    mapped.droppedDiagrams > 0
  ) {
    const parts: string[] = [];
    if (mapped.missingImages.length > 0) {
      parts.push(
        `${mapped.missingImages.length} image${mapped.missingImages.length > 1 ? "s" : ""} missing from the vault`,
      );
    }
    if (mapped.removedAttachments > 0) {
      parts.push(
        `${mapped.removedAttachments} attachment${mapped.removedAttachments > 1 ? "s" : ""} skipped`,
      );
    }
    if (mapped.droppedDiagrams > 0) {
      parts.push(
        `${mapped.droppedDiagrams} diagram${mapped.droppedDiagrams > 1 ? "s" : ""} failed to render`,
      );
    }
    new Notice(`Export finished with: ${parts.join(", ")}`, 8000);
  }

  return {
    folder,
    missingImages: mapped.missingImages,
    removedAttachments: mapped.removedAttachments,
    droppedDiagrams: mapped.droppedDiagrams,
  };
}
