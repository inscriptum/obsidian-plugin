import { Notice, type App } from "obsidian";
import type { WikiHooks } from "../texto/extensions/wikilink";
import { wikiFiles } from "./wikiFiles";
import { ConfirmModal } from "../ui/ConfirmModal";
import { UmNotepad } from "../storage/um/umNotepad";
import { UM_MAX_FILE_BYTES } from "../storage/um/umTypes";
import type { WikiFile } from "../texto/extensions/wikilink";

interface WikiNotepadView {
  file?: { path: string } | null;
  wikiPages(): { id: string; title: string; order: number }[];
  openWikiPage(id: string): Promise<boolean>;
}

function isVaultPath(path: string): boolean {
  return !!path && !path.startsWith("/") && !path.includes("\\") &&
    !path.split("/").some((part) => !part || part === "." || part === ".." || part === ".git");
}

/** Indexed vault links stay in Obsidian. Hidden, adapter-discovered files
 * use the operating system's associated application as a minimal fallback. */
export function createWikiHooks(app: App, sourcePath: () => string): WikiHooks {
  const cache = wikiFiles(app.vault);
  const openNotepads = () => (app.workspace.getLeavesOfType?.("notepad-view") ?? [])
    .filter((leaf) => typeof (leaf.view as unknown as WikiNotepadView).wikiPages === "function");
  const isHiddenFile = (path: string) =>
    path.split("/").some((part) => part.startsWith(".")) &&
    cache.hasHiddenFile(path);
  return {
    listFiles: () => {
      const path = sourcePath();
      const live = openNotepads().find((leaf) => (leaf.view as unknown as WikiNotepadView).file?.path === path);
      const pages = live ? (live.view as unknown as WikiNotepadView).wikiPages().map((page): WikiFile => ({
        path, pageId: page.id, name: page.title || "Untitled",
        detail: `${path} · ${page.order + 1} · ${page.id}`,
      })) : [];
      return [...cache.list(), ...pages];
    },
    onFilesChanged: (listener) => cache.subscribe(listener),
    listPages: async (path) => {
      try {
      if (!isVaultPath(path)) throw new Error("Invalid vault path");
      const live = openNotepads().find((leaf) => (leaf.view as unknown as WikiNotepadView).file?.path === path);
      let descriptors: { id: string; title: string; order: number }[];
      if (live) {
        descriptors = (live.view as unknown as WikiNotepadView).wikiPages();
      } else {
        const stat = await app.vault.adapter.stat(path);
        if (stat?.type !== "file") throw new Error("File not found");
        if (stat.size > UM_MAX_FILE_BYTES) throw new Error("File is too large");
        const bytes = await app.vault.adapter.readBinary(path);
        descriptors = UmNotepad.fromBytes(new Uint8Array(bytes)).notes().map((note) => ({
          id: note.id, title: note.title || "Untitled", order: note.order,
        }));
      }
      return descriptors.map((page): WikiFile => ({
        path, pageId: page.id, name: page.title,
        detail: `${path} · ${page.order + 1} · ${page.id}`,
      }));
      } catch (error) {
        new Notice(`Cannot list pages of ${path}: ${error instanceof Error ? error.message : String(error)}`);
        return [];
      }
    },
    isResolved: (path) => app.vault.getAbstractFileByPath(path) != null || isHiddenFile(path),
    openTarget: (path, pageId) => {
      void (async () => {
        if (!isVaultPath(path)) {
          new Notice(`Invalid vault path: ${path}`);
          return;
        }
        const file = await app.vault.adapter.stat(path);
        if (file?.type !== "file") {
          new Notice(`File not found in vault: ${path}`);
          return;
        }
        const indexed = app.vault.getAbstractFileByPath(path) != null;
        const registry = (app as App & { viewRegistry?: { getTypeByExtension?: (extension: string) => string | null } }).viewRegistry;
        const extension = path.split("/").pop()?.split(".").pop()?.toLowerCase() ?? "";
        const supported = !registry?.getTypeByExtension || !!registry.getTypeByExtension(extension);
        if (indexed && supported) {
          if (pageId) {
            let leaf = openNotepads().find((item) => (item.view as unknown as WikiNotepadView).file?.path === path);
            if (!leaf) {
              await app.workspace.openLinkText(path, sourcePath(), false);
              leaf = openNotepads().find((item) => (item.view as unknown as WikiNotepadView).file?.path === path);
            }
            if (!leaf) {
              new Notice(`Page is missing or unavailable: ${pageId}`);
              return;
            }
            app.workspace.setActiveLeaf(leaf, { focus: true });
            if (!await (leaf.view as unknown as WikiNotepadView).openWikiPage(pageId)) {
              new Notice(`Page is missing or unavailable: ${pageId}`);
              return;
            }
            return;
          }
          await app.workspace.openLinkText(path, sourcePath(), false);
          return;
        }
        const open = (app as App & { openWithDefaultApp?: (filePath: string) => Promise<void> | void }).openWithDefaultApp;
        if (!open) {
          new Notice(`External file opening is unavailable: ${path}`);
          return;
        }
        new ConfirmModal(app, {
          title: "Cannot open file in Obsidian",
          message: pageId
            ? `The file ${path} is not available in the vault index, so its page cannot be opened in Inscriptum. Open the file externally?`
            : indexed ? `No Obsidian view is available for ${path}.` : `The file ${path} is not available in the vault index.`,
          confirmText: "Open in external application",
          onConfirm: () => {
            void (async () => {
              const current = await app.vault.adapter.stat(path);
              if (current?.type !== "file") {
                new Notice(`File not found in vault: ${path}`);
                return;
              }
              await open.call(app, path);
            })().catch(() => new Notice(`Cannot access or open file: ${path}`));
          },
        }).open();
      })().catch(() => new Notice(`Cannot access or open file: ${path}`));
    },
  };
}
