import { type App, Notice } from "obsidian";

/** Only exact indexed paths. Obsidian's fuzzy link resolution can pick a
 * different file with the same basename or offer to create a missing one. */
export async function openDiagramLink(app: App, uri: string): Promise<void> {
  if (!/^obsidian:\/\/open\?[^#\s]+$/u.test(uri)) return;
  const fields = new Map<string, string>();
  try {
    for (const pair of uri.slice(uri.indexOf("?") + 1).split("&")) {
      const match = /^(vault|file)=([^=]+)$/.exec(pair);
      if (!match || fields.has(match[1])) return;
      fields.set(match[1], decodeURIComponent(match[2].replace(/\+/g, " ")));
    }
  } catch {
    return;
  }
  if (fields.has("vault") && fields.get("vault") !== app.vault.getName()) return;
  const path = fields.get("file");
  if (!path || /[\\:\p{Cc}]/u.test(path) || path.split("/").some(part => !part || part.startsWith("."))) return;
  const file = app.vault.getFileByPath(path);
  if (file?.path !== path) {
    new Notice(`File not found in vault: ${path}`);
    return;
  }
  await app.workspace.getLeaf(false).openFile(file);
}
