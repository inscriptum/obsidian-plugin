import { describe, expect, it } from "vitest";
import { moveUmExpanded, readUmExpanded, writeUmExpanded } from "./umViewState";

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
