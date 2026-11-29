import { describe, expect, it, vi } from "vitest";
import { NotepadView } from "../NotepadView";

describe("notepad scroll teardown", () => {
  it("saves the last observed position when Obsidian detaches the scroller", () => {
    const save = vi.fn();
    const view = Object.create(NotepadView.prototype) as { saveScroll(): void };
    Object.assign(view, {
      app: { saveLocalStorage: save },
      scrollPath: "a.um",
      scrollRestorePending: false,
      scrollSaveTimer: null,
      scrollerEl: { isConnected: false, scrollTop: 0 },
      lastScrollTop: 830,
    });
    view.saveScroll();
    expect(save).toHaveBeenCalledWith("inscriptum-notepad-scroll-a.um", { top: 830 });
  });

  it("does not overwrite a saved position when closing during restoration", () => {
    const save = vi.fn();
    const view = Object.create(NotepadView.prototype) as { saveScroll(): void };
    Object.assign(view, {
      app: { saveLocalStorage: save },
      scrollPath: "a.um",
      scrollRestorePending: true,
      scrollSaveTimer: null,
      scrollerEl: { isConnected: false, scrollTop: 0 },
      lastScrollTop: 830,
    });
    view.saveScroll();
    expect(save).not.toHaveBeenCalled();
  });
});
