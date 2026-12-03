import { describe, expect, it, vi } from "vitest";
import type { App } from "obsidian";
import { Notice } from "obsidian";
import { createWikiHooks } from "./wikiHooks";

const confirm = vi.hoisted(() => ({ options: null as null | { onConfirm: () => void } }));
vi.mock("../ui/ConfirmModal", () => ({
  ConfirmModal: class {
    constructor(_app: unknown, options: { onConfirm: () => void }) { confirm.options = options; }
    open() {}
  },
}));

describe("wikilink opening", () => {
  function setup() {
    const indexed = { path: "regular.md" };
    const stat = vi.fn(async () => ({ type: "file" as const, ctime: 0, mtime: 0, size: 1 }));
    const openExternal = vi.fn(async () => {});
    const openLinkText = vi.fn(async () => {});
    const app = {
      vault: {
        getAbstractFileByPath: (path: string) => path === indexed.path ? indexed : null,
        getAllLoadedFiles: () => [],
        getFiles: () => [{ path: indexed.path, basename: "regular" }],
        adapter: {
          list: async (path: string) => path === "/"
            ? { files: [], folders: [".hidden"] }
            : { files: [".hidden/example.note"], folders: [] },
          stat,
        },
      },
      workspace: { openLinkText, setActiveLeaf: vi.fn() },
      openWithDefaultApp: openExternal,
    } as unknown as App;
    return { app, stat, openExternal, openLinkText };
  }

  it("checks indexed paths and asks before opening a hidden file externally", async () => {
    const { app, openExternal, openLinkText } = setup();
    const hooks = createWikiHooks(app, () => "source.note");
    hooks.openTarget("regular.md");
    await vi.waitFor(() => expect(openLinkText).toHaveBeenCalledWith("regular.md", "source.note", false));
    expect(hooks.isResolved(".hidden/example.note")).toBe(false);
    await new Promise<void>((resolve) => hooks.onFilesChanged!(resolve));
    expect(hooks.isResolved(".hidden/example.note")).toBe(true);
    expect(hooks.isResolved(".hidden/missing.note")).toBe(false);
    hooks.openTarget(".hidden/example.note");
    await vi.waitFor(() => expect(confirm.options).not.toBeNull());
    expect(openExternal).not.toHaveBeenCalled();
    confirm.options!.onConfirm();
    await vi.waitFor(() => expect(openExternal).toHaveBeenCalledWith(".hidden/example.note"));
    expect(openLinkText).toHaveBeenCalledTimes(1);
  });

  it("reports an access error without trying to create or open a file", async () => {
    const { app, stat, openLinkText, openExternal } = setup();
    const notices = Notice as typeof Notice & { messages: string[] };
    notices.messages.length = 0;
    stat.mockRejectedValueOnce(new Error("permission denied"));
    createWikiHooks(app, () => "source.note").openTarget("regular.md");
    await vi.waitFor(() => expect(notices.messages).toContain("Cannot access or open file: regular.md"));
    expect(openLinkText).not.toHaveBeenCalled();
    expect(openExternal).not.toHaveBeenCalled();
  });

  it("rejects paths outside the vault before accessing the adapter", () => {
    const { app, stat, openLinkText } = setup();
    const notices = Notice as typeof Notice & { messages: string[] };
    notices.messages.length = 0;
    createWikiHooks(app, () => "").openTarget("../outside.note");
    expect(stat).not.toHaveBeenCalled();
    expect(openLinkText).not.toHaveBeenCalled();
    expect(notices.messages).toContain("Invalid vault path: ../outside.note");
  });

  it("offers external opening for indexed files without a registered view", async () => {
    const { app, openLinkText, openExternal } = setup();
    (app as unknown as { viewRegistry: unknown }).viewRegistry = { getTypeByExtension: () => null };
    confirm.options = null;
    createWikiHooks(app, () => "").openTarget("regular.md");
    await vi.waitFor(() => expect(confirm.options).not.toBeNull());
    expect(openLinkText).not.toHaveBeenCalled();
    expect(openExternal).not.toHaveBeenCalled();
  });

  it("uses the live notebook for page choices and navigation without reloading", async () => {
    const { app, openLinkText } = setup();
    const openWikiPage = vi.fn(async (id: string) => id === "page-2");
    let title = "Same";
    const view = {
      file: { path: "regular.md" },
      wikiPages: () => [
        { id: "page-1", title: "Same", order: 0 },
        { id: "page-2", title, order: 1 },
      ],
      openWikiPage,
    };
    const leaf = { view };
    const workspace = app.workspace as unknown as { getLeavesOfType: () => unknown[]; setActiveLeaf: ReturnType<typeof vi.fn> };
    workspace.getLeavesOfType = () => [leaf];
    workspace.setActiveLeaf = vi.fn();
    const hooks = createWikiHooks(app, () => "regular.md");
    expect(hooks.listFiles("").filter((choice) => choice.pageId).map((choice) => choice.pageId)).toEqual(["page-1", "page-2"]);
    const choices = await hooks.listPages!("regular.md");
    expect(choices.map((choice) => choice.pageId)).toEqual(["page-1", "page-2"]);
    expect(choices[0].detail).not.toEqual(choices[1].detail);
    title = "Renamed";
    expect(hooks.listFiles("").find((choice) => choice.pageId === "page-2")?.name).toBe("Renamed");
    expect((await hooks.listPages!("regular.md"))[1]).toMatchObject({ name: "Renamed", pageId: "page-2" });
    hooks.openTarget("regular.md", "page-2");
    await vi.waitFor(() => expect(openWikiPage).toHaveBeenCalledWith("page-2"));
    expect(openLinkText).not.toHaveBeenCalled();
    expect(workspace.setActiveLeaf).toHaveBeenCalledWith(leaf, { focus: true });
  });

  it("reports a missing page rather than substituting another", async () => {
    const { app } = setup();
    const view = { file: { path: "regular.md" }, wikiPages: () => [], openWikiPage: vi.fn(async () => false) };
    (app.workspace as unknown as { getLeavesOfType: () => unknown[] }).getLeavesOfType = () => [{ view }];
    const notices = Notice as typeof Notice & { messages: string[] };
    notices.messages.length = 0;
    createWikiHooks(app, () => "").openTarget("regular.md", "deleted");
    await vi.waitFor(() => expect(notices.messages).toContain("Page is missing or unavailable: deleted"));
    expect(view.openWikiPage).toHaveBeenCalledOnce();
  });

  it("reports a file removed after discovery instead of opening it", async () => {
    const { app, stat, openExternal } = setup();
    const hooks = createWikiHooks(app, () => "");
    hooks.listFiles();
    await new Promise<void>((resolve) => hooks.onFilesChanged!(resolve));
    stat.mockResolvedValueOnce(null as never);
    const notices = Notice as typeof Notice & { messages: string[] };
    notices.messages.length = 0;
    hooks.openTarget(".hidden/example.note");
    await vi.waitFor(() => expect(notices.messages).toContain("File not found in vault: .hidden/example.note"));
    expect(openExternal).not.toHaveBeenCalled();
  });
});
