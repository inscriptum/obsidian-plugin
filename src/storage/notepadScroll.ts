import type { FoldStorageApp } from "./foldPersistence";

const PREFIX = "inscriptum-notepad-scroll-";

export function readNotepadScroll(app: FoldStorageApp, path: string): number | null {
  try {
    const data: unknown = typeof app.loadLocalStorage === "function"
      ? app.loadLocalStorage(PREFIX + path)
      : JSON.parse(window.localStorage.getItem(PREFIX + path) ?? "null") as unknown;
    if (data && typeof data === "object" && "top" in data && typeof data.top === "number" && Number.isFinite(data.top) && data.top >= 0) return data.top;
  } catch { /* unavailable local storage */ }
  return null;
}

export function writeNotepadScroll(app: FoldStorageApp, path: string, top: number): void {
  if (!Number.isFinite(top) || top < 0) return;
  try {
    const data = { top };
    if (typeof app.saveLocalStorage === "function") app.saveLocalStorage(PREFIX + path, data);
    else window.localStorage.setItem(PREFIX + path, JSON.stringify(data));
  } catch { /* editing must work without local storage */ }
}
