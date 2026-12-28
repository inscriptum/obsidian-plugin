import { describe, expect, it, vi } from "vitest";
import type { Menu } from "obsidian";
import { installMobileCreateMenu } from "./mobileCreateMenu";

describe("Android create menu integration", () => {
  it("keeps host actions, follows the active notebook and restores both hooks", () => {
    let opened = false;
    const notebook = vi.fn();
    const page = vi.fn();
    const picked = vi.fn();
    const entries: Array<{ title: string; icon: string; click: () => void }> = [];
    const menu = { addItem: (build: (item: unknown) => void) => {
      const entry = { title: "", icon: "", click: () => {} };
      const item = { setTitle: (title: string) => { entry.title = title; return item; }, setIcon: (icon: string) => { entry.icon = icon; return item; }, onClick: (click: () => void) => { entry.click = click; return item; } };
      build(item); entries.push(entry);
    } } as unknown as Menu;
    const originalMenu = () => menu;
    const navbar = { createNewMenu: originalMenu };
    const sources = new Map<string, { pick: (id: string) => unknown }>();
    const originalToolbar = () => { sources.set("navbar:new", { pick: picked }); return { fab: { options: [{ id: "host", title: "Note", symbol: "edit_square" }] } }; };
    const chrome = { sources, getAndroidToolbar: originalToolbar, requestPost: vi.fn(), getNativeButton: vi.fn(() => ({ image: "png-data" })) };
    const integration = installMobileCreateMenu(navbar, chrome, [
      { id: "notebook", title: "Notebook", icon: "book-open", symbol: "menu_book", available: () => true, run: notebook },
      { id: "page", title: "Page", icon: "file-plus", symbol: "note_add", available: () => opened, run: page },
    ], "New tab");
    navbar.createNewMenu();
    expect(entries.map((entry) => entry.title)).toEqual(["Notebook"]);
    entries[0].click();
    expect(notebook).toHaveBeenCalledOnce();
    expect(chrome.getAndroidToolbar().fab.options.map((option) => option.id)).toEqual(["host", "notebook"]);
    opened = true;
    const toolbar = chrome.getAndroidToolbar();
    expect(toolbar.fab.options.map((option) => option.id)).toEqual(["host", "notebook", "page"]);
    expect(toolbar.fab.options[1]).toMatchObject({ image: "png-data" });
    expect(sources.has("notebook:icon")).toBe(false);
    sources.get("navbar:new")!.pick("page");
    sources.get("navbar:new")!.pick("host");
    expect(page).toHaveBeenCalledOnce();
    expect(picked).toHaveBeenCalledWith("host");
    integration.dispose();
    expect(navbar.createNewMenu).toBe(originalMenu);
    expect(chrome.getAndroidToolbar).toBe(originalToolbar);
    sources.get("navbar:new")!.pick("page");
    expect(page).toHaveBeenCalledOnce();
  });
  it("opens the host menu from the legacy plus and restores the click on disposal", () => {
    const containerEl = document.createElement("div");
    const newTab = document.createElement("div");
    newTab.className = "mobile-navbar-action-new-tab";
    newTab.append(document.createElement("span"));
    containerEl.append(newTab);
    document.body.append(containerEl);
    const shown = vi.fn();
    const hostClick = vi.fn();
    const openNewTab = vi.fn();
    const labels: string[] = [];
    const menu = {
      addItem: (build: (item: unknown) => void) => {
        const item = { setTitle: (title: string) => { labels.push(title); return item; }, setIcon: () => item, onClick: () => item };
        build(item);
      },
      showAtPosition: shown,
    } as unknown as Menu;
    const navbar = { containerEl, openNewTab, createNewMenu: () => menu };
    containerEl.addEventListener("click", hostClick);
    const integration = installMobileCreateMenu(navbar, undefined, [], "New tab");
    const button = containerEl.querySelector("span")!;
    button.click();
    expect(shown).toHaveBeenCalledOnce();
    expect(labels).toEqual(["New tab"]);
    expect(hostClick).not.toHaveBeenCalled();
    integration.dispose();
    button.click();
    expect(hostClick).toHaveBeenCalledOnce();
    containerEl.remove();
  });

});
