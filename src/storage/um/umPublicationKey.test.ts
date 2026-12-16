import { describe, expect, it, vi } from "vitest";
import type { TFile, Vault } from "obsidian";
import { UmDocument } from "./umDocument";
import { prepareUmPublicationKey } from "./umVault";

function fixture() {
  const files = new Map<string, ArrayBuffer>();
  const writeBinary = vi.fn(async (path: string, data: ArrayBuffer) => { files.set(path, data); });
  const vault = {
    adapter: {
      stat: vi.fn(async (path: string) => ({ size: files.get(path)?.byteLength ?? 0, mtime: 1 })),
      writeBinary,
      rename: vi.fn(async (from: string, to: string) => {
        const data = files.get(from);
        if (!data) throw new Error("missing temporary file");
        files.set(to, data);
        files.delete(from);
      }),
    },
  } as unknown as Vault;
  return { vault, writeBinary, file: { path: "test.um", name: "test.um" } as TFile, bytes: () => new Uint8Array(files.get("test.um") ?? new ArrayBuffer(0)) };
}

describe("document publication key", () => {
  it("creates unique valid keys that survive round trips", () => {
    const keys = new Set(Array.from({ length: 100 }, () => UmDocument.empty().data.manifest.key));
    expect(keys.size).toBe(100);
    for (const key of keys) expect(key).toMatch(/^[0-9a-f]{64}$/);
    const note = UmDocument.empty();
    expect(UmDocument.fromBytes(note.serialize()).data.manifest.key).toBe(note.data.manifest.key);
  });

  it("persists a key for a legacy document and keeps it on subsequent preparation", async () => {
    const old = UmDocument.empty();
    delete old.data.manifest.key;
    const note = UmDocument.fromBytes(old.serialize());
    expect(note.data.manifest.key).toBeUndefined();
    const f = fixture();
    const key = await prepareUmPublicationKey(f.file, f.vault, note);
    expect(UmDocument.fromBytes(f.bytes()).data.manifest.key).toBe(key);
    expect(await prepareUmPublicationKey(f.file, f.vault, note)).toBe(key);
  });

  it("does not return a key when persistence fails and retries safely", async () => {
    const note = UmDocument.empty();
    delete note.data.manifest.key;
    const f = fixture();
    f.writeBinary.mockRejectedValueOnce(new Error("write failed"));
    await expect(prepareUmPublicationKey(f.file, f.vault, note)).rejects.toThrow("write failed");
    const key = note.data.manifest.key;
    expect(await prepareUmPublicationKey(f.file, f.vault, note)).toBe(key);
    expect(UmDocument.fromBytes(f.bytes()).data.manifest.key).toBe(key);
  });

  it("rejects malformed keys without writing or disclosing them", async () => {
    const note = UmDocument.empty();
    note.data.manifest.key = "secret-invalid";
    const f = fixture();
    await expect(prepareUmPublicationKey(f.file, f.vault, note)).rejects.toThrow("Invalid document publication key");
    expect(f.writeBinary).not.toHaveBeenCalled();
    expect(note.data.manifest.key).toBe("secret-invalid");
  });
});
