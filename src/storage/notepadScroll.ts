import type { FoldStorageApp } from "./foldPersistence";

const PREFIX = "inscriptum-notepad-scroll-";
const CURSOR_PREFIX = "inscriptum-notepad-cursor-";

export interface NotepadCursor { pageId: string; anchor: number; head: number }

function load(app: FoldStorageApp, key: string): unknown {
  if (typeof app.loadLocalStorage === "function") return app.loadLocalStorage(key);
  try {
    const raw = window.localStorage.getItem(key);
    return raw == null ? null : JSON.parse(raw) as unknown;
  } catch { return null; }
}

function save(app: FoldStorageApp, key: string, value: unknown): void {
  if (typeof app.saveLocalStorage === "function") {
    app.saveLocalStorage(key, value);
    return;
  }
  try {
    if (value == null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, JSON.stringify(value));
  } catch { /* unavailable local storage */ }
}

/** Move both device-local positions for a note when its path changes. */
export function moveNotepadScrollState(app: FoldStorageApp, oldPath: string, newPath: string): void {
  if (oldPath === newPath) return;
  try {
    const scroll = load(app, PREFIX + oldPath);
    const cursor = load(app, CURSOR_PREFIX + oldPath);
    if (scroll != null) save(app, PREFIX + newPath, scroll);
    if (cursor != null) save(app, CURSOR_PREFIX + newPath, cursor);
    if (scroll != null) save(app, PREFIX + oldPath, null);
    if (cursor != null) save(app, CURSOR_PREFIX + oldPath, null);
  } catch { /* editing must work without local storage */ }
}

export function readNotepadCursor(app: FoldStorageApp, path: string): NotepadCursor | null {
  try {
    const data = load(app, CURSOR_PREFIX + path);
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
    save(app, CURSOR_PREFIX + path, cursor);
  } catch { /* editing must work without local storage */ }
}

export function readNotepadScroll(app: FoldStorageApp, path: string): number | null {
  try {
    const data = load(app, PREFIX + path);
    if (data && typeof data === "object" && "top" in data && typeof data.top === "number" && Number.isFinite(data.top) && data.top >= 0) return data.top;
  } catch { /* unavailable local storage */ }
  return null;
}

export function writeNotepadScroll(app: FoldStorageApp, path: string, top: number): void {
  if (!Number.isFinite(top) || top < 0) return;
  try {
    save(app, PREFIX + path, { top });
  } catch { /* editing must work without local storage */ }
}
