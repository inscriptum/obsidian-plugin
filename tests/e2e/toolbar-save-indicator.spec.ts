import { expect, test } from "@playwright/test";
import { noteDoc, p, taskList } from "./fixtures/docs";
import { clickInsideText, mountToolbar, openHarness } from "./helpers";

test("cursor moves and folding do not show the saving indicator", async ({ page }) => {
  await openHarness(page);
  await mountToolbar(page, noteDoc(
    p("cursor position"),
    { type: "heading", attrs: { level: 1 }, content: [{ type: "text", text: "Heading" }] },
    p("heading body"),
    taskList([{ text: "parent task", sub: [{ text: "child task" }] }]),
  ), { mobile: false });
  const meta = page.locator(".note-toolbar__meta");
  await expect(meta).toContainText("Saved");
  const paragraph = page.locator(".texto-editor .ProseMirror > p", { hasText: "cursor position" });
  await clickInsideText(page, paragraph, "cursor position", "end");
  await page.keyboard.press("ArrowLeft");
  await expect(meta).toContainText("Saved");
  const heading = page.locator(".texto-heading-fold-chevron-host");
  await heading.hover();
  await heading.click();
  await expect(meta).toContainText("Saved");
  await heading.click();
  const task = page.locator(".texto-task-fold-chevron").first();
  await task.hover();
  await task.click();
  await expect(meta).toContainText("Saved");
  await task.click();
});

test("mobile dock follows pending, failed, and successful writes", async ({ page }) => {
  await openHarness(page);
  await mountToolbar(page, noteDoc(p("mobile save state")), { mobile: true });
  const status = page.locator(".mobile-save-status");
  await expect(status).toHaveText("Saved");
  await page.evaluate(() => {
    const toolbar = document.querySelector(".note-toolbar-host") as HTMLElement & {
      props: { saveStatus: { dirty(): void; begin(): unknown; fail(attempt: unknown, reason: string): void } };
    };
    const state = toolbar.props.saveStatus;
    state.dirty();
    (window as unknown as { testSaveAttempt: unknown }).testSaveAttempt = state.begin();
  });
  await expect(status).toHaveText("Saving…");
  await page.waitForTimeout(700);
  await expect(status).toHaveText("Saving…");
  await page.evaluate(() => {
    const toolbar = document.querySelector(".note-toolbar-host") as HTMLElement & {
      props: { saveStatus: { fail(attempt: unknown, reason: string): void } };
    };
    toolbar.props.saveStatus.fail((window as unknown as { testSaveAttempt: unknown }).testSaveAttempt, "error");
  });
  await expect(status).toHaveText("Save failed");
});
