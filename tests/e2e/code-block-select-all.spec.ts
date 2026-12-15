import { expect, test, type Page } from "@playwright/test";
import { heading, noteDoc, p } from "./fixtures/docs";
import { mount, openHarness } from "./helpers";

const code = (lines: string[]) => ({
  type: "hljsCodeBlock",
  content: lines.map((text) => ({
    type: "hljsCodeBlockRow",
    attrs: { class: "l" },
    ...(text ? { content: [{ type: "text", text }] } : {}),
  })),
});

async function caretInRow(
  page: Page,
  blockIndex: number,
  rowIndex: number,
  offset: number,
) {
  await page.evaluate(
    ({ blockIndex, rowIndex, offset }) => {
      const editor = window.__e2e.editor!;
      let index = 0;
      let position = -1;
      editor.state.doc.descendants((node, pos) => {
        if (node.type.name !== "hljsCodeBlock") return true;
        if (index++ === blockIndex) {
          let rowPos = pos + 1;
          for (let i = 0; i < rowIndex; i++) rowPos += node.child(i).nodeSize;
          position = rowPos + 1 + offset;
        }
        return false;
      });
      if (position < 0) throw new Error("Code block not found");
      editor.view.focus();
      editor.commands.setTextSelection(position);
    },
    { blockIndex, rowIndex, offset },
  );
}

test("Mod-a selects and copies a multi-line code block from each caret position", async ({
  page,
}) => {
  await openHarness(page);
  await mount(
    page,
    noteDoc(p("before"), code(["alpha", "", "omega"]), p("after")),
  );
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  for (const [row, offset] of [
    [0, 0],
    [0, 3],
    [1, 0],
    [2, 5],
  ]) {
    await caretInRow(page, 0, row, offset);
    await page.keyboard.press("ControlOrMeta+a");
    expect(await page.evaluate(() => window.getSelection()?.toString())).toBe(
      "alpha\n\nomega",
    );
    await page.keyboard.press("ControlOrMeta+c");
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
      "alpha\n\nomega",
    );
  }
});

test("selects only the current nested or adjacent code block", async ({
  page,
}) => {
  await openHarness(page);
  await mount(
    page,
    noteDoc(
      p("before"),
      { type: "blockquote", content: [code(["nested"])] },
      code(["adjacent"]),
      p("after"),
    ),
  );
  for (const [index, expected] of [
    [0, "nested"],
    [1, "adjacent"],
  ] as const) {
    await caretInRow(page, index, 0, 2);
    await page.keyboard.press("ControlOrMeta+a");
    expect(await page.evaluate(() => window.getSelection()?.toString())).toBe(
      expected,
    );
  }
});

test("empty blocks and repeated selection do not throw", async ({ page }) => {
  await openHarness(page);
  await mount(page, noteDoc(code([""]), p("after")));
  await caretInRow(page, 0, 0, 0);
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("ControlOrMeta+a");
  expect(await page.evaluate(() => window.__e2e.lastError())).toBeFalsy();
  expect(
    await page.evaluate(() => window.__e2e.editor!.state.doc.textContent),
  ).toContain("after");
});

for (const [platform, shortcut] of [
  ["Linux x86_64", "Control+a"],
  ["MacIntel", "Meta+a"],
] as const) {
  test(`document selection outside code keeps folded sections folded on ${platform}`, async ({
    page,
  }) => {
    await page.addInitScript((value) => {
      Object.defineProperty(navigator, "platform", {
        value,
        configurable: true,
      });
    }, platform);
    await openHarness(page);
    await mount(
      page,
      noteDoc(
        heading(2, "Section"),
        p("hidden"),
        heading(2, "Next"),
        p("visible"),
        code(["code"]),
      ),
    );
    await page.evaluate(() => {
      const editor = window.__e2e.editor!;
      let headingPos = -1;
      editor.state.doc.descendants((node, pos) => {
        if (node.type.name === "heading" && headingPos < 0) headingPos = pos;
      });
      editor.commands.foldHeading(headingPos);
      editor.view.focus();
      editor.commands.setTextSelection(headingPos + 2);
    });
    expect(await page.evaluate(() => window.__e2e.headingFolds())).toHaveLength(
      1,
    );
    await page.keyboard.press(shortcut);
    expect(await page.evaluate(() => window.__e2e.headingFolds())).toHaveLength(
      1,
    );
    const selected = await page.evaluate(() => {
      const { selection, doc } = window.__e2e.editor!.state;
      return { from: selection.from, to: selection.to, size: doc.content.size };
    });
    expect(selected.from).toBeLessThan(4);
    expect(selected.to).toBeGreaterThan(selected.size - 4);
  });
}
