import { describe, expect, it, vi } from "vitest";
import type { TFile, Vault } from "obsidian";
import { UmNotepad } from "./umNotepad";
import { prepareUmPublicationKey } from "./umVault";

function fixture() {
  let stored = new ArrayBuffer(0);
  const vault = {
    adapter: {
      stat: vi.fn(async () => ({ size: stored.byteLength, mtime: 1 })),
      writeBinary: vi.fn(async (_path: string, data: ArrayBuffer) => { stored = data; }),
      rename: vi.fn(async () => {}),
    },
  } as unknown as Vault;
  return { vault, file: { path: "test.um", name: "test.um" } as TFile, bytes: () => new Uint8Array(stored) };
}

describe("document publication key", () => {
  it("creates unique valid keys that survive round trips", () => {
    const keys = new Set(Array.from({ length: 100 }, () => UmNotepad.empty().data.manifest.key));
    expect(keys.size).toBe(100);
    for (const key of keys) expect(key).toMatch(/^[0-9a-f]{64}$/);
    const note = UmNotepad.empty();
    expect(UmNotepad.fromBytes(note.serialize()).data.manifest.key).toBe(note.data.manifest.key);
  });

  it("persists a key for a legacy document and keeps it on subsequent preparation", async () => {
    const old = UmNotepad.empty();
    delete old.data.manifest.key;
    const note = UmNotepad.fromBytes(old.serialize());
    expect(note.data.manifest.key).toBeUndefined();
    const f = fixture();
    const key = await prepareUmPublicationKey(f.file, f.vault, note);
    expect(UmNotepad.fromBytes(f.bytes()).data.manifest.key).toBe(key);
    expect(await prepareUmPublicationKey(f.file, f.vault, note)).toBe(key);
  });

  it("does not return a key when persistence fails and retries safely", async () => {
    const note = UmNotepad.empty();
    delete note.data.manifest.key;
    const f = fixture();
    vi.mocked(f.vault.adapter.writeBinary).mockRejectedValueOnce(new Error("write failed"));
    await expect(prepareUmPublicationKey(f.file, f.vault, note)).rejects.toThrow("write failed");
    const key = note.data.manifest.key;
    expect(await prepareUmPublicationKey(f.file, f.vault, note)).toBe(key);
    expect(UmNotepad.fromBytes(f.bytes()).data.manifest.key).toBe(key);
  });

  it("rejects malformed keys without writing or disclosing them", async () => {
    const note = UmNotepad.empty();
    note.data.manifest.key = "secret-invalid";
    const f = fixture();
    await expect(prepareUmPublicationKey(f.file, f.vault, note)).rejects.toThrow("Invalid document publication key");
    expect(f.vault.adapter.writeBinary).not.toHaveBeenCalled();
    expect(note.data.manifest.key).toBe("secret-invalid");
  });
});
