import type { Menu } from "obsidian";
import type { Editor } from "../texto/core";
import type { FoldStorageApp } from "./foldPersistence";

const PREFIX = "inscriptum-spellcheck-";

export function readSpellcheckOverride(app: FoldStorageApp, path: string): boolean | null {
  try {
    const value = typeof app.loadLocalStorage === "function"
      ? app.loadLocalStorage(PREFIX + path)
      : JSON.parse(window.localStorage.getItem(PREFIX + path) ?? "null") as unknown;
    return value != null && typeof value === "object" && "enabled" in value && typeof value.enabled === "boolean" ? value.enabled : null;
  } catch {
    return null;
  }
}

export function writeSpellcheckOverride(app: FoldStorageApp, path: string, value: boolean | null): void {
  try {
    if (typeof app.saveLocalStorage === "function") app.saveLocalStorage(PREFIX + path, value === null ? null : { enabled: value });
    else if (value === null) window.localStorage.removeItem(PREFIX + path);
    else window.localStorage.setItem(PREFIX + path, JSON.stringify({ enabled: value }));
  } catch {
    // Storage may be unavailable; never interrupt editing.
  }
}

export function moveSpellcheckOverride(app: FoldStorageApp, oldPath: string, newPath: string): void {
  const value = readSpellcheckOverride(app, oldPath);
  if (value === null || oldPath === newPath) return;
  writeSpellcheckOverride(app, newPath, value);
  writeSpellcheckOverride(app, oldPath, null);
}

export function applySpellcheck(editor: Editor, enabled: boolean): void {
  editor.setOptions({ editorProps: { ...editor.options.editorProps, attributes: { spellcheck: String(enabled) } } });
}

export function addSpellcheckMenu(menu: Menu, app: FoldStorageApp, path: string, global: boolean, refresh: () => void): void {
  const current = readSpellcheckOverride(app, path);
  const choices: Array<[string, boolean | null]> = [
    [`Spell check: use global (${global ? "on" : "off"})`, null],
    ["Spell check: on", true],
    ["Spell check: off", false],
  ];
  for (const [title, value] of choices) {
    menu.addItem(item => item.setTitle(title).setChecked(current === value).onClick(() => {
      writeSpellcheckOverride(app, path, value);
      refresh();
    }));
  }
}
