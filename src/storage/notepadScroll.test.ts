import { describe, expect, it } from "vitest";
import { readNotepadScroll, writeNotepadScroll } from "./notepadScroll";

describe("notepad scroll storage", () => {
  it("stores independent positions including zero and rejects malformed values", () => {
    const values = new Map<string, unknown>();
    const app = { loadLocalStorage: (key: string) => values.get(key), saveLocalStorage: (key: string, value: unknown) => values.set(key, value) };
    expect(readNotepadScroll(app, "a.um")).toBeNull();
    writeNotepadScroll(app, "a.um", 0);
    writeNotepadScroll(app, "b.um", 1234);
    expect(readNotepadScroll(app, "a.um")).toBe(0);
    expect(readNotepadScroll(app, "b.um")).toBe(1234);
    writeNotepadScroll(app, "b.um", NaN);
    expect(readNotepadScroll(app, "b.um")).toBe(1234);
    values.set("inscriptum-notepad-scroll-a.um", { top: -1 });
    expect(readNotepadScroll(app, "a.um")).toBeNull();
  });

  it("uses localStorage if the host does not provide local storage", () => {
    writeNotepadScroll({}, "scroll-fixture.um", 42);
    expect(readNotepadScroll({}, "scroll-fixture.um")).toBe(42);
    window.localStorage.removeItem("inscriptum-notepad-scroll-scroll-fixture.um");
  });
});
