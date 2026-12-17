import { expect, it, onTestFinished } from "vitest";
import { WorkspaceLeaf } from "../__mocks__/obsidian";
import { UmView } from "../UmView";

it("reserves the live comments margin when deciding whether to push the page", () => {
  const view = new UmView(new WorkspaceLeaf() as never);
  document.body.append(view.contentEl);
  onTestFinished(() => view.contentEl.remove());
  const scroller = document.createElement("div");
  const sections = document.createElement("div");
  view.contentEl.append(scroller);
  scroller.append(sections);
  sections.style.maxWidth = "918px";
  view.contentEl.style.setProperty("--nav-page-gap", "25px");
  let width = 1400;
  Object.defineProperty(view.contentEl, "clientWidth", { get: () => width });
  Object.assign(view, {
    scrollerEl: scroller,
    sectionsEl: sections,
    scrollbarWidth: () => 0,
  });
  const fits = () => view["navFits"]();
  expect(fits()).toBe(true);
  scroller.style.marginRight = "320px";
  expect(fits()).toBe(false);
  width = 1562;
  expect(fits()).toBe(false);
  width = 1563;
  expect(fits()).toBe(true);
  width = 1400;
  scroller.style.marginRight = "0px";
  expect(fits()).toBe(true);
});
