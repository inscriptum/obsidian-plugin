import { describe, expect, it, vi } from "vitest";
import { addSpellcheckMenu, applySpellcheck, moveSpellcheckOverride, readSpellcheckOverride, writeSpellcheckOverride } from "./spellcheck";

describe("document spellcheck", () => {
  it("inherits, persists explicit values and moves them with a file", () => {
    const values = new Map<string, unknown>();
    const app = { loadLocalStorage: (key: string) => values.get(key), saveLocalStorage: (key: string, value: unknown) => { if (value) values.set(key, value); else values.delete(key); } };
    expect(readSpellcheckOverride(app, "a.note")).toBeNull();
    writeSpellcheckOverride(app, "a.note", false);
    expect(readSpellcheckOverride(app, "a.note")).toBe(false);
    moveSpellcheckOverride(app, "a.note", "folder/b.note");
    expect(readSpellcheckOverride(app, "a.note")).toBeNull();
    expect(readSpellcheckOverride(app, "folder/b.note")).toBe(false);
    writeSpellcheckOverride(app, "folder/b.note", true);
    expect(readSpellcheckOverride(app, "folder/b.note")).toBe(true);
    writeSpellcheckOverride(app, "folder/b.note", null);
    expect(readSpellcheckOverride(app, "folder/b.note")).toBeNull();
  });

  it("uses localStorage when the host API is unavailable", () => {
    const path = "spellcheck-test.note";
    writeSpellcheckOverride({}, path, false);
    expect(readSpellcheckOverride({}, path)).toBe(false);
    writeSpellcheckOverride({}, path, null);
    expect(readSpellcheckOverride({}, path)).toBeNull();
  });

  it("offers all three choices and refreshes after choosing one", () => {
    const values = new Map<string, unknown>();
    const app = { loadLocalStorage: (key: string) => values.get(key), saveLocalStorage: (key: string, value: unknown) => { if (value) values.set(key, value); else values.delete(key); } };
    const rows: Array<{ title?: string; checked?: boolean | null; click?: () => void }> = [];
    const menu = { addItem: (callback: (item: unknown) => void) => {
      const row: typeof rows[number] = {}; rows.push(row);
      const item = { setTitle: (title: string) => { row.title = title; return item; }, setChecked: (checked: boolean | null) => { row.checked = checked; return item; }, onClick: (click: () => void) => { row.click = click; return item; } };
      callback(item);
    } };
    const refresh = vi.fn();
    addSpellcheckMenu(menu as never, app, "a.um", false, refresh);
    expect(rows.map(row => row.checked)).toEqual([true, false, false]);
    expect(rows[0].title).toContain("off");
    rows[1].click?.();
    expect(readSpellcheckOverride(app, "a.um")).toBe(true);
    expect(refresh).toHaveBeenCalledOnce();
  });

  it("updates editor props without changing the document", () => {
    const setOptions = vi.fn();
    const editor = { options: { editorProps: { handleClick: () => false } }, setOptions };
    applySpellcheck(editor as never, false);
    expect(setOptions).toHaveBeenCalledWith({ editorProps: { handleClick: editor.options.editorProps.handleClick, attributes: { spellcheck: "false" } } });
  });
});
