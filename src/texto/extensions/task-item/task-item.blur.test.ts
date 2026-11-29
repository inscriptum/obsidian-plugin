import { describe, it, expect, afterEach } from "vitest";
import { Platform } from "obsidian";
import { Editor } from "../../core/Editor";
import { getExtensions } from "../../getExtensions";
import { VIEW_TAG } from "./task-item";

/**
 * The mobile checkbox tap blurs the editor before the flip: the keyboard
 * closing after the toggle resizes the viewport, and the WebView then
 * scrolls the last-focused editable — the caret parked elsewhere — into
 * view (issue checkbox-tap-scroll-jump). No caret anchor, no jump.
 */

function renderTaskItem(checked: boolean) {
  const el = createDiv();
  document.body.appendChild(el);
  const editor = new Editor({
    element: el,
    content: {
      type: "noteDoc",
      content: [
        { type: "noteTitle", content: [] },
        {
          type: "taskList",
          content: [
            {
              type: "taskItem",
              attrs: { checked },
              content: [{ type: "paragraph", content: [{ type: "text", text: "hello" }] }],
            },
          ],
        },
      ],
    },
    extensions: getExtensions(),
    editable: true,
  });
  const item = el.querySelector(VIEW_TAG);
  return { item, editor, el, destroy: () => { editor.destroy(); el.remove(); } };
}

function taskItemChecked(editor: Editor): boolean | null {
  let checked: boolean | null = null;
  editor.state.doc.descendants((node) => {
    if (node.type.name === "taskItem" && checked == null) checked = !!node.attrs.checked;
  });
  return checked;
}

afterEach(() => {
  Platform.isMobile = false;
});

describe("taskItem checkbox tap focus behavior", () => {
  it("blurs the editor before flipping on mobile", () => {
    Platform.isMobile = true;
    const { item, editor, destroy } = renderTaskItem(false);
    editor.view.dom.focus();
    expect(document.activeElement).toBe(editor.view.dom);

    const label = item?.querySelector("label");
    label?.click();

    // the caret anchor is gone before the keyboard-close resize
    expect(document.activeElement).not.toBe(editor.view.dom);
    // and the toggle itself still happened
    expect(taskItemChecked(editor)).toBe(true);
    destroy();
  });

  it("keeps focus on desktop", () => {
    const { item, editor, destroy } = renderTaskItem(false);
    editor.view.dom.focus();
    expect(document.activeElement).toBe(editor.view.dom);

    item?.querySelector("label")?.click();

    expect(document.activeElement).toBe(editor.view.dom);
    expect(taskItemChecked(editor)).toBe(true);
    destroy();
  });
});
