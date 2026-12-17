import { expect, it, onTestFinished } from "vitest";
import { WorkspaceLeaf } from "../__mocks__/obsidian";
import { UmView } from "../UmView";

it("reserves the live comments margin when deciding whether to push the page", () => {
  const view = new UmView(new WorkspaceLeaf() as never);
  const styles = createEl("style");
  styles.textContent = `
    .nav-test { --nav-page-gap: 25px; }
    .nav-test .notepad-sections { max-width: 918px; }
    .nav-test.comments-open .notepad-scroller { margin-right: 320px; }
  `;
  view.contentEl.classList.add("nav-test");
  view.contentEl.append(styles);
  document.body.append(view.contentEl);
  onTestFinished(() => view.contentEl.remove());
  const scroller = createDiv("notepad-scroller");
  const sections = createDiv("notepad-sections");
  view.contentEl.append(scroller);
  scroller.append(sections);
  let width = 1400;
  Object.defineProperty(view.contentEl, "clientWidth", { get: () => width });
  Object.assign(view, {
    scrollerEl: scroller,
    sectionsEl: sections,
    scrollbarWidth: () => 0,
  });
  const fits = () => view["navFits"]();
  expect(fits()).toBe(true);
  view.contentEl.classList.add("comments-open");
  expect(fits()).toBe(false);
  width = 1562;
  expect(fits()).toBe(false);
  width = 1563;
  expect(fits()).toBe(true);
  width = 1400;
  view.contentEl.classList.remove("comments-open");
  expect(fits()).toBe(true);
});
