import { describe, expect, it } from "vitest";
import { parseSvgElement, renderMermaid } from "../../src/texto/extensions/mermaid/mermaidApi";
import { boardProgress } from "../../src/texto/extensions/mermaid/progress";

const board = (counts: number[], settings = "done: [col5]") =>
  "---\ninscriptum:\n  progress:\n    " + settings + "\n---\nkanban\n" +
  counts.map((count, i) => `  col${i + 2}["Column ${i}"]\n` +
    Array.from({ length: count }, (_, j) => `    c${i}_${j}[Card]\n`).join("")).join("");

async function svg(code: string) {
  return parseSvgElement(await renderMermaid(code))!;
}

describe("Kanban progress", () => {
  it.each([
    [[0, 0, 0, 30], "30/30 · 100%"],
    [[23, 1, 0, 4], "4/28 · 14.3%"],
    [[1, 0, 0, 1], "1/2 · 50%"],
    [[0, 0, 0, 0], "0/0"],
  ] as const)("counts the fixed board %j", async (counts, label) => {
    const root = await svg(board([...counts]));
    expect(root.querySelector(".inscriptum-progress")?.textContent).toBe(label);
    expect(Array.from(root.querySelectorAll(".pele-count"), el => Number(el.textContent))).toEqual(counts);
  });

  it("recalculates by ID after moves and label changes", async () => {
    const settings = "done: [col4, col5]\n    exclude: [col3]";
    const first = await svg(board([1, 2, 1, 1], settings));
    expect(first.querySelector(".inscriptum-progress")?.textContent).toBe("2/3 · 66.7%");
    const next = await svg(board([0, 2, 2, 1], settings).replace("Column 2", "Закрыто"));
    expect(next.querySelector(".inscriptum-progress")?.textContent).toBe("3/3 · 100%");
    expect(boardProgress([{ id: "a", items: [1] }, { id: "b", items: [] }], { done: ["b"], exclude: ["a"] }))
      .toEqual({ completed: 0, total: 0, percent: null });
  });

  it.each(["done: []", "done: col5", "done: [missing]", "done: [col5", "done: [col5]\n    exclude: [col5]"])("warns without hiding cards for %s", async settings => {
    const root = await svg(board([1, 0, 0, 1], settings));
    expect(root.querySelectorAll(".pele-card")).toHaveLength(2);
    expect(root.querySelector(".inscriptum-progress")?.textContent).toMatch(/Check|Unknown|excluded/);
    expect(root.querySelector(".inscriptum-progress rect")).toBeNull();
  });

  it("leaves unconfigured boards alone", async () => {
    expect((await svg("kanban\n  a[Done]")).querySelector(".inscriptum-progress")).toBeNull();
  });
});

it("distinguishes explicit Medium priority from an unmarked card", async () => {
  const root = await svg("kanban\n  a[Todo]\n    x[Unmarked]\n  b[Done]\n    y[Medium]@{ priority: 'Medium' }");
  expect(root.querySelectorAll(".pele-priority")).toHaveLength(1);
  expect(root.querySelector("[data-id=y] .pele-priority")).not.toBeNull();
});

describe("per-board colors", () => {
  const code = board([1, 0, 0, 1]).replace("  progress:", '  kanban:\n    columns:\n      col2:\n        bg: "#3B82F6"\n      col5:\n        bg: "#22C55E33"\n  progress:');
  it("tints by ID without changing cards, other columns or the default accent", async () => {
    const root = await svg(code);
    expect(Array.from(root.querySelectorAll(".pele-column > rect"), el => el.getAttribute("fill")))
      .toEqual(["#3B82F624", "var(--_s)", "var(--_s)", "#22C55E33"]);
    expect(root.querySelector(".pele-card rect")?.getAttribute("fill")).toBe("var(--_bg)");
    expect(root.querySelector(".inscriptum-progress rect:last-child")?.getAttribute("fill")).toBe("var(--_c)");
    const plain = await svg(code.replace("  progress:\n    done: [col5]", ""));
    expect(plain.querySelector(".inscriptum-progress")).toBeNull();
    expect(plain.querySelector(".pele-column > rect")?.getAttribute("fill")).toBe("#3B82F624");
  });

  it("only applies column backgrounds defined through bg", async () => {
    const mixed = code.replace("col2:\n        bg:", 'col3:\n        other: "#64748B"\n      col2:');
    const root = await svg(mixed);
    expect(root.querySelector('[data-id="col2"] > rect')?.getAttribute("fill")).toBe("var(--_s)");
    expect(root.querySelector('[data-id="col3"] > rect')?.getAttribute("fill")).toBe("var(--_s)");
    expect(root.querySelector('[data-id="col5"] > rect')?.getAttribute("fill")).toBe("#22C55E33");
  });

  it("overrides only the completed bar and ignores unsafe paint values", async () => {
    const green = await svg(code.replace("done:", 'color: "#22C55E"\n    done:'));
    expect(green.querySelector(".inscriptum-progress rect:last-child")?.getAttribute("fill")).toBe("#22C55E");
    const unsafe = await svg(code.replace("#3B82F6", "url(https://example.org)").replace("done:", 'color: "url(#anything)"\n    done:'));
    expect(unsafe.querySelector(".pele-column > rect")?.getAttribute("fill")).toBe("var(--_s)");
    expect(unsafe.querySelector(".inscriptum-progress rect:last-child")?.getAttribute("fill")).toBe("var(--_c)");
  });
});
