import { describe, expect, it } from "vitest";
import { moveUmScrollState, readUmCursor, readUmScroll, writeUmCursor, writeUmScroll } from "./umScroll";

describe("notepad scroll storage", () => {
  it("stores independent positions including zero and rejects malformed values", () => {
    const values = new Map<string, unknown>();
    const app = { loadLocalStorage: (key: string) => values.get(key), saveLocalStorage: (key: string, value: unknown) => values.set(key, value) };
    expect(readUmScroll(app, "a.um")).toBeNull();
    writeUmScroll(app, "a.um", 0);
    writeUmScroll(app, "b.um", 1234);
    expect(readUmScroll(app, "a.um")).toBe(0);
    expect(readUmScroll(app, "b.um")).toBe(1234);
    writeUmScroll(app, "b.um", NaN);
    expect(readUmScroll(app, "b.um")).toBe(1234);
    values.set("inscriptum-notepad-scroll-a.um", { top: -1 });
    expect(readUmScroll(app, "a.um")).toBeNull();
  });

  it("uses localStorage if the host does not provide local storage", () => {
    writeUmScroll({}, "scroll-fixture.um", 42);
    expect(readUmScroll({}, "scroll-fixture.um")).toBe(42);
    window.localStorage.removeItem("inscriptum-notepad-scroll-scroll-fixture.um");
  });

  it("stores the last cursor separately per file and rejects invalid positions", () => {
    const values = new Map<string, unknown>();
    const app = { loadLocalStorage: (key: string) => values.get(key), saveLocalStorage: (key: string, value: unknown) => values.set(key, value) };
    writeUmCursor(app, "a.um", { pageId: "page", anchor: 12, head: 15 });
    writeUmCursor(app, "b.um", { pageId: "other", anchor: 0, head: 0 });
    expect(readUmCursor(app, "a.um")).toEqual({ pageId: "page", anchor: 12, head: 15 });
    expect(readUmCursor(app, "b.um")?.pageId).toBe("other");
    values.set("inscriptum-notepad-cursor-a.um", { pageId: "page", anchor: -1, head: 2 });
    expect(readUmCursor(app, "a.um")).toBeNull();
  });

  it("moves saved scroll and cursor to the renamed file and clears the old keys", () => {
    const values = new Map<string, unknown>();
    const app = { loadLocalStorage: (key: string) => values.get(key), saveLocalStorage: (key: string, value: unknown) => {
      if (value == null) values.delete(key);
      else values.set(key, value);
    } };
    writeUmScroll(app, "old/book.um", 640);
    writeUmCursor(app, "old/book.um", { pageId: "page-1", anchor: 8, head: 11 });

    moveUmScrollState(app, "old/book.um", "new/book.um");

    expect(readUmScroll(app, "old/book.um")).toBeNull();
    expect(readUmCursor(app, "old/book.um")).toBeNull();
    expect(readUmScroll(app, "new/book.um")).toBe(640);
    expect(readUmCursor(app, "new/book.um")).toEqual({ pageId: "page-1", anchor: 8, head: 11 });
  });
});
