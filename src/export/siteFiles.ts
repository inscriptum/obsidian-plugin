/**
 * Host-independent vocabulary of a site export's files: which payload
 * extensions may ship, how their files are named, and the stylesheet every
 * site carries. Both hosts (the Obsidian plugin and the Node renderer)
 * resolve images through the same allocator, so the same source always
 * produces the same file name; the renderer imports this module directly
 * because `exportWebsite.ts` is coupled to the obsidian API.
 */

import notebookCss from "../styles/notebook.css?raw";
import checkCss from "../texto/extensions/task-item/checkIcon.css?raw";
import noteCss from "./assets/main.css?raw";

/** The stylesheet written next to index.html (fonts embedded as data URIs). */
export const EXPORT_NOTE_CSS = [notebookCss, checkCss, noteCss].join("\n");

/** File extensions the export is allowed to read from the vault and publish
 *  into the site's images/ folder. Everything else (notes, .um containers,
 *  dot-files) must never leave the vault through an image reference.
 *
 *  Trust model (review CR-21, owner decision — documented vault trust):
 *  vault media is published AS-IS; an svg carrying a <script> would only
 *  execute if the published FILE were opened directly — on the site itself
 *  figures embed it via <img>, which never executes scripts. The vault is
 *  trusted the same way Obsidian's own preview trusts it; sanitizing
 *  arbitrary svg is a separate feature if publishing ever opens to
 *  untrusted sources. The Node renderer (whose `.um` payloads are NOT a
 *  documented-trust vault) sanitizes user SVG before shipping. */
export const IMAGE_EXTENSIONS = new Set([
  "png",
  "jpg",
  "jpeg",
  "gif",
  "webp",
  "svg",
  "bmp",
  "avif",
]);

/** Characters not allowed in exported image file names. */
const INVALID_IMAGE_NAME_CHARS = /[/\\:*?"<>|]/g;

/** Source-derived base file name for an exported image (`notes/pic.png` →
 *  `pic.png`, unsafe characters replaced). A path without a slash is used
 *  whole — the naive `Math.max(indexOf, 0) + 1` would eat its first letter. */
export function imageBaseName(vaultPath: string): string {
  const slash = vaultPath.lastIndexOf("/");
  const base = slash >= 0 ? vaultPath.slice(slash + 1) : vaultPath;
  const dot = base.lastIndexOf(".");
  const stem = dot > 0 ? base.slice(0, dot) : base;
  const ext = dot > 0 ? base.slice(dot) : "";
  return `${stem.replace(INVALID_IMAGE_NAME_CHARS, "-")}${ext}`;
}

/**
 * Shared namespace for the files an export writes into `images/`: images
 * claim their source-derived names here and diagrams allocate in the same
 * space, so a vault image named `diagram-1.svg` can never overwrite a
 * diagram file (or another image).
 */
export interface ExportNameAllocator {
  /** Reserve an exact name; false when it is already taken. */
  claim(name: string): boolean;
  /** First free `stem[-n]ext` in the namespace. */
  allocate(stem: string, ext: string): string;
}

export function createExportNameAllocator(): ExportNameAllocator {
  const used = new Set<string>();
  return {
    claim(name: string): boolean {
      if (used.has(name)) return false;
      used.add(name);
      return true;
    },
    allocate(stem: string, ext: string): string {
      let name = `${stem}${ext}`;
      let counter = 2;
      while (used.has(name)) {
        name = `${stem}-${counter}${ext}`;
        counter += 1;
      }
      used.add(name);
      return name;
    },
  };
}
