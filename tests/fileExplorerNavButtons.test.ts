import { describe, it, expect, beforeAll, vi } from "vitest";
import NotesPlugin from "../src/main";

/**
 * Structural test for NotesPlugin.ensureFileExplorerButton — pure DOM
 * logic (querySelector + createDiv + insertBefore) against a file-explorer
 * nav-bar sketch. The method only touches two this-members (the create
 * callbacks, inside the click listeners), so a fake this with spies is
 * enough; setIcon comes from the obsidian test mock.
 */

beforeAll(() => {
  // Obsidian patches createDiv onto HTMLElement (object form: cls + attr);
  // jsdom has none.
  const proto = HTMLElement.prototype as unknown as Record<string, unknown>;
  proto["createSpan"] ??= function (this: HTMLElement) {
    const el = document.createElement("span");
    this.appendChild(el);
    return el;
  };
  proto["createDiv"] ??= function (
    this: HTMLElement,
    attrs?: string | { cls?: string; attr?: Record<string, string> },
  ) {
    const el = document.createElement("div");
    if (typeof attrs === "string") {
      el.className = attrs;
    } else if (attrs != null) {
      if (attrs.cls) el.className = attrs.cls;
      if (attrs.attr) {
        for (const [key, value] of Object.entries(attrs.attr)) {
          el.setAttribute(key, value);
        }
      }
    }
    this.appendChild(el);
    return el;
  };
});

interface FakePluginThis {
  createQuickNotepad: () => unknown;
  createNewNote: () => unknown;
}

const ensureFileExplorerButton = (
  NotesPlugin.prototype as unknown as {
    ensureFileExplorerButton: (this: FakePluginThis) => void;
  }
).ensureFileExplorerButton;

function buildExplorer(): HTMLElement {
  document.body.innerHTML = "";
  const leaf = document.createElement("div");
  leaf.className = "workspace-leaf-content";
  leaf.dataset["type"] = "file-explorer";
  const container = document.createElement("div");
  container.className = "nav-buttons-container";
  const native = document.createElement("div");
  native.className = "clickable-icon nav-action-button";
  native.setAttribute("aria-label", "New note");
  container.appendChild(native);
  leaf.appendChild(container);
  document.body.appendChild(leaf);
  return container;
}

function labelsOf(container: HTMLElement): string[] {
  return Array.from(container.children).map(
    (el) => el.getAttribute("aria-label") ?? "",
  );
}

describe("NotesPlugin.ensureFileExplorerButton", () => {
  it("adds one icon to .um files and removes it when a file is renamed", () => {
    const container = buildExplorer();
    const leaf = container.parentElement!;
    const row = document.createElement("div");
    row.className = "nav-file-title";
    row.dataset.path = "book.um";
    leaf.append(row);
    const callbacks = { createQuickNotepad: vi.fn(), createNewNote: vi.fn() };
    ensureFileExplorerButton.call(callbacks);
    ensureFileExplorerButton.call(callbacks);
    expect(row.querySelectorAll(".inscriptum-um-file-icon")).toHaveLength(1);
    expect(row.querySelector(".inscriptum-um-file-icon")?.getAttribute("aria-hidden")).toBe("true");
    row.dataset.path = "book.md";
    ensureFileExplorerButton.call(callbacks);
    expect(row.querySelector(".inscriptum-um-file-icon")).toBeNull();
  });

  it("inserts a single notebook action after the native New note action", () => {
    const container = buildExplorer();
    const createQuickNotepad = vi.fn();
    const callbacks = { createQuickNotepad, createNewNote: vi.fn() };
    ensureFileExplorerButton.call(callbacks);
    ensureFileExplorerButton.call(callbacks);
    expect(labelsOf(container)).toEqual(["New note", "New notebook"]);
    const button = container.querySelector<HTMLElement>(".inscriptum-nav-new-um")!;
    expect(button.getAttribute("type")).toBe("button");
    expect(container.querySelector(".inscriptum-nav-new-note")).toBeNull();
    button.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(createQuickNotepad).toHaveBeenCalledTimes(1);
    expect(callbacks.createNewNote).not.toHaveBeenCalled();
  });

  it("restores the notebook action after Obsidian rearranges the toolbar", () => {
    const container = buildExplorer();
    const callbacks = { createQuickNotepad: vi.fn(), createNewNote: vi.fn() };
    ensureFileExplorerButton.call(callbacks);
    container.insertBefore(container.lastElementChild!, container.firstChild);
    ensureFileExplorerButton.call(callbacks);
    expect(labelsOf(container)).toEqual(["New note", "New notebook"]);
  });
});
