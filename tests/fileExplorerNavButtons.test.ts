import { describe, it, expect, beforeAll, vi } from "vitest";
import NotesPlugin from "../src/main";
import { Platform } from "obsidian";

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
  createQuickUm: () => unknown;
  createNewNote: () => unknown;
  nativeExplorerActions: Map<unknown, HTMLElement>;
  app?: unknown;
}

function fakePlugin() {
  return { createQuickUm: vi.fn(), createNewNote: vi.fn(), nativeExplorerActions: new Map<unknown, HTMLElement>() };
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
  it("leaves notebook file rows without plugin icons", () => {
    const container = buildExplorer();
    const row = document.createElement("div");
    row.className = "nav-file-title";
    row.dataset.path = "book.um";
    container.parentElement!.append(row);
    ensureFileExplorerButton.call(fakePlugin());
    expect(row.children).toHaveLength(0);
  });

  it("inserts a single notebook action after the native New note action", () => {
    const container = buildExplorer();
    const callbacks = fakePlugin();
    ensureFileExplorerButton.call(callbacks);
    ensureFileExplorerButton.call(callbacks);
    expect(labelsOf(container)).toEqual(["New note", "New notebook"]);
    const button = container.querySelector<HTMLElement>(".inscriptum-nav-new-um")!;
    expect(button.getAttribute("type")).toBe("button");
    expect(container.querySelector(".inscriptum-nav-new-note")).toBeNull();
    button.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(callbacks.createQuickUm).toHaveBeenCalledTimes(1);
    expect(callbacks.createNewNote).not.toHaveBeenCalled();
  });

  it("restores the notebook action after Obsidian rearranges the toolbar", () => {
    const container = buildExplorer();
    const callbacks = fakePlugin();
    ensureFileExplorerButton.call(callbacks);
    container.insertBefore(container.lastElementChild!, container.firstChild);
    ensureFileExplorerButton.call(callbacks);
    expect(labelsOf(container)).toEqual(["New note", "New notebook"]);
  });

  it("registers a single native view action, executes it, and replaces stale views", () => {
    document.body.innerHTML = "";
    document.body.classList.add("has-native-chrome");
    const createView = () => {
      const containerEl = document.createElement("div");
      containerEl.innerHTML = '<div class="nav-buttons-container"><div><div class="nav-action-button" aria-label="New note"></div></div></div>';
      document.body.appendChild(containerEl);
      return {
        containerEl,
        addAction: vi.fn((_icon: string, title: string, callback: () => void) => {
          const button = document.createElement("button");
          button.setAttribute("aria-label", title);
          button.addEventListener("click", callback);
          containerEl.appendChild(button);
          return button;
        }),
      };
    };
    const first = createView();
    const second = createView();
    let views = [first];
    const callbacks = { ...fakePlugin(), app: { workspace: { getLeavesOfType: () => views.map(view => ({ view })) } } };
    try {
      ensureFileExplorerButton.call(callbacks);
      ensureFileExplorerButton.call(callbacks);
      expect(first.addAction).toHaveBeenCalledTimes(1);
      expect(labelsOf(first.containerEl.querySelector('.nav-buttons-container > div')!)).toEqual(["New notebook", "New note"]);
      document.querySelector<HTMLButtonElement>('[aria-label="New notebook"]')!.click();
      expect(callbacks.createQuickUm).toHaveBeenCalledTimes(1);
      views = [second];
      ensureFileExplorerButton.call(callbacks);
      expect(document.querySelectorAll('[aria-label="New notebook"]')).toHaveLength(1);
      expect(second.addAction).toHaveBeenCalledTimes(1);
    } finally {
      document.body.classList.remove("has-native-chrome");
      document.body.innerHTML = "";
    }
  });

  it("removes the legacy button when switching to native chrome and restores it when switching back", () => {
    const container = buildExplorer();
    const view = {
      containerEl: container.parentElement!,
      addAction: vi.fn((_icon: string, title: string) => {
        const button = document.createElement("button");
        button.setAttribute("aria-label", title);
        container.appendChild(button);
        return button;
      }),
    };
    const callbacks = { ...fakePlugin(), app: { workspace: { getLeavesOfType: () => [{ view }] } } };
    try {
      ensureFileExplorerButton.call(callbacks);
      expect(container.querySelectorAll(".inscriptum-nav-new-um")).toHaveLength(1);
      document.body.classList.add("has-native-chrome");
      ensureFileExplorerButton.call(callbacks);
      expect(container.querySelectorAll(".inscriptum-nav-new-um")).toHaveLength(0);
      expect(container.querySelectorAll('[aria-label="New notebook"]')).toHaveLength(1);
      document.body.classList.remove("has-native-chrome");
      ensureFileExplorerButton.call(callbacks);
      expect(container.querySelectorAll(".inscriptum-nav-new-um")).toHaveLength(1);
      expect(container.querySelectorAll('[aria-label="New notebook"]')).toHaveLength(1);
    } finally {
      document.body.classList.remove("has-native-chrome");
      document.body.innerHTML = "";
    }
  });

  it("removes the legacy button from a separate sidebar document", () => {
    const sidebar = document.implementation.createHTMLDocument("sidebar");
    sidebar.body.innerHTML = '<div class="workspace-leaf-content"><div class="nav-buttons-container"><div class="inscriptum-nav-new-um"></div><div class="nav-action-button"></div></div></div>';
    const containerEl = sidebar.body.firstElementChild as HTMLElement;
    const view = { containerEl, addAction: vi.fn(() => {
      const button = sidebar.createElement("button");
      containerEl.appendChild(button);
      return button;
    }) };
    const callbacks = { ...fakePlugin(), app: { workspace: { getLeavesOfType: () => [{ view }] } } };
    document.body.classList.add("has-native-chrome");
    try {
      ensureFileExplorerButton.call(callbacks);
      expect(sidebar.querySelector(".inscriptum-nav-new-um")).toBeNull();
      expect(view.addAction).toHaveBeenCalledTimes(1);
    } finally {
      document.body.classList.remove("has-native-chrome");
    }
  });

  it("registers an explorer menu action on mobile without native chrome", () => {
    const container = buildExplorer();
    const hidden = document.createElement("div");
    hidden.style.display = "none";
    hidden.appendChild(container.firstElementChild!);
    container.appendChild(hidden);
    const view = { containerEl: container.parentElement!, addAction: vi.fn(() => {
      const button = document.createElement("button");
      button.setAttribute("aria-label", "New notebook");
      container.appendChild(button);
      return button;
    }) };
    const callbacks = { ...fakePlugin(), app: { workspace: { getLeavesOfType: () => [{ view }] } } };
    Platform.isMobile = true;
    try {
      ensureFileExplorerButton.call(callbacks);
      expect(labelsOf(hidden)).toEqual(["New notebook", "New note"]);
      expect(container.querySelector(".inscriptum-nav-new-um")).toBeNull();
    } finally {
      Platform.isMobile = false;
      document.body.innerHTML = "";
    }
  });
  it("keeps the legacy mobile button when the explorer has no addAction", () => {
    const container = buildExplorer();
    const view = { containerEl: container.parentElement! };
    const callbacks = { ...fakePlugin(), app: { workspace: { getLeavesOfType: () => [{ view }] } } };
    Platform.isMobile = true;
    try {
      ensureFileExplorerButton.call(callbacks);
      ensureFileExplorerButton.call(callbacks);
      expect(labelsOf(container)).toEqual(["New note", "New notebook"]);
      container.querySelector<HTMLElement>(".inscriptum-nav-new-um")!.click();
      expect(callbacks.createQuickUm).toHaveBeenCalledOnce();
    } finally {
      Platform.isMobile = false;
      document.body.innerHTML = "";
    }
  });

});
