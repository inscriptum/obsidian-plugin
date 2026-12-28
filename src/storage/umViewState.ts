import type { FoldStorageApp } from "./foldPersistence";

const PREFIX = "inscriptum-um-expanded-";

type StorageApp = FoldStorageApp & { vault?: { getName(): string } };

function key(app: StorageApp, path: string): string {
  // Obsidian's API already isolates vaults; the fallback must do so itself.
  return typeof app.loadLocalStorage === "function" ? PREFIX + path
    : `${PREFIX}${encodeURIComponent(app.vault?.getName() ?? "")}:${path}`;
}

function loadUmExpanded(app: StorageApp, path: string): Set<string> | null {
  const k = key(app, path);
  const value = typeof app.loadLocalStorage === "function"
    ? app.loadLocalStorage(k)
    : JSON.parse(window.localStorage.getItem(k) ?? "null") as unknown;
  if (!Array.isArray(value) || !value.every((id) => typeof id === "string")) return null;
  return new Set(value);
}

export function readUmExpanded(app: StorageApp, path: string): Set<string> | null {
  try { return loadUmExpanded(app, path); } catch { return null; }
}

export function writeUmExpanded(app: StorageApp, path: string, ids: Set<string>): void {
  try {
    const k = key(app, path);
    if (typeof app.saveLocalStorage === "function") app.saveLocalStorage(k, [...ids]);
    else window.localStorage.setItem(k, JSON.stringify([...ids]));
  } catch { /* The document remains usable when local storage is unavailable. */ }
}

/** Apply one pane's choice to the latest shared device-local state. */
export function updateUmExpanded(
  app: StorageApp, path: string, id: string, expanded: boolean, fallback: Set<string>,
): void {
  try {
    const latest = loadUmExpanded(app, path) ?? new Set(fallback);
    if (expanded) latest.add(id);
    else latest.delete(id);
    writeUmExpanded(app, path, latest);
  } catch { /* Never replace another pane's state after a failed read. */ }
}

export function moveUmExpanded(app: StorageApp, oldPath: string, newPath: string): void {
  if (oldPath === newPath) return;
  const ids = readUmExpanded(app, oldPath);
  if (ids === null) return;
  writeUmExpanded(app, newPath, ids);
  // Keep the old key: losing local storage during migration must not lose state.
}
