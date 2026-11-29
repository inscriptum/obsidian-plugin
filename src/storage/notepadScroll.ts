import type { FoldStorageApp } from "./foldPersistence";

const PREFIX = "inscriptum-notepad-scroll-";
const CURSOR_PREFIX = "inscriptum-notepad-cursor-";

export interface NotepadCursor { pageId: string; anchor: number; head: number }

export function readNotepadCursor(app: FoldStorageApp, path: string): NotepadCursor | null {
  try {
    const data: unknown = typeof app.loadLocalStorage === "function"
      ? app.loadLocalStorage(CURSOR_PREFIX + path)
      : JSON.parse(window.localStorage.getItem(CURSOR_PREFIX + path) ?? "null") as unknown;
    if (data && typeof data === "object" && "pageId" in data && typeof data.pageId === "string" &&
      "anchor" in data && typeof data.anchor === "number" && Number.isSafeInteger(data.anchor) && data.anchor >= 0 &&
      "head" in data && typeof data.head === "number" && Number.isSafeInteger(data.head) && data.head >= 0) {
      return { pageId: data.pageId, anchor: data.anchor, head: data.head };
    }
  } catch { /* unavailable local storage */ }
  return null;
}

export function writeNotepadCursor(app: FoldStorageApp, path: string, cursor: NotepadCursor): void {
  try {
    if (typeof app.saveLocalStorage === "function") app.saveLocalStorage(CURSOR_PREFIX + path, cursor);
    else window.localStorage.setItem(CURSOR_PREFIX + path, JSON.stringify(cursor));
  } catch { /* editing must work without local storage */ }
}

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
