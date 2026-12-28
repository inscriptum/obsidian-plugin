import { describe, expect, it, vi } from "vitest";
import { moveUmExpanded, readUmExpanded, updateUmExpanded, writeUmExpanded } from "./umViewState";

describe("device-local UM page expansion", () => {
  it("distinguishes no choice from an explicitly empty choice and isolates files", () => {
    const values = new Map<string, unknown>();
    const app = { loadLocalStorage: (key: string) => values.get(key), saveLocalStorage: (key: string, value: unknown) => values.set(key, value) };
    expect(readUmExpanded(app, "a.um")).toBeNull();
    writeUmExpanded(app, "a.um", new Set());
    writeUmExpanded(app, "b.um", new Set(["p1", "p2"]));
    expect(readUmExpanded(app, "a.um")).toEqual(new Set());
    expect(readUmExpanded(app, "b.um")).toEqual(new Set(["p1", "p2"]));
    moveUmExpanded(app, "b.um", "renamed.um");
    expect(readUmExpanded(app, "renamed.um")).toEqual(new Set(["p1", "p2"]));
    values.set("inscriptum-um-expanded-a.um", [123]);
    expect(readUmExpanded(app, "a.um")).toBeNull();
  });

  it("merges changes from panes with stale expansion snapshots", () => {
    const values = new Map<string, unknown>();
    const app = { loadLocalStorage: (key: string) => values.get(key), saveLocalStorage: (key: string, value: unknown) => values.set(key, value) };
    const paneA = new Set(["legacy"]);
    const paneB = new Set(paneA);
    updateUmExpanded(app, "book.um", "a", true, paneA);
    updateUmExpanded(app, "book.um", "b", true, paneB);
    expect(readUmExpanded(app, "book.um")).toEqual(new Set(["legacy", "a", "b"]));
    updateUmExpanded(app, "book.um", "legacy", false, paneA);
    expect(readUmExpanded(app, "book.um")).toEqual(new Set(["a", "b"]));
    updateUmExpanded(app, "book.um", "a", false, paneB);
    expect(readUmExpanded(app, "book.um")).toEqual(new Set(["b"]));
  });

  it("does not replace another pane's state if reading storage fails", () => {
    const save = vi.fn();
    const app = { loadLocalStorage: () => { throw new Error("unavailable"); }, saveLocalStorage: save };
    updateUmExpanded(app, "book.um", "page", true, new Set());
    expect(save).not.toHaveBeenCalled();
  });

  it("isolates fallback storage by vault and tolerates storage errors", () => {
    const a = { vault: { getName: () => "vault-a" } };
    const b = { vault: { getName: () => "vault-b" } };
    writeUmExpanded(a, "book.um", new Set(["page"]));
    expect(readUmExpanded(b, "book.um")).toBeNull();
    expect(readUmExpanded(a, "book.um")).toEqual(new Set(["page"]));
    const unavailable = { loadLocalStorage: () => { throw new Error("unavailable"); }, saveLocalStorage: () => { throw new Error("unavailable"); } };
    expect(readUmExpanded(unavailable, "book.um")).toBeNull();
    expect(() => writeUmExpanded(unavailable, "book.um", new Set())).not.toThrow();
    window.localStorage.removeItem("inscriptum-um-expanded-vault-a:book.um");
  });
});
