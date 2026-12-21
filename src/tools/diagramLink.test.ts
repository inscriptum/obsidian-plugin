import { expect, it, vi } from "vitest";
import type { App } from "obsidian";
import { openDiagramLink } from "./diagramLink";

it("opens an exact existing path in either local copy", async () => {
  for (const name of ["dev", "copy"]) {
    const file = { path: "My Folder/a.um" };
    const openFile = vi.fn();
    const app = {
      vault: { getName: () => name, getFileByPath: (path: string) => path === file.path ? file : null },
      workspace: { getLeaf: () => ({ openFile }) },
    } as unknown as App;
    const query = "file=My%20Folder%2Fa.um";
    for (const uri of [
      "new?" + query, "open?vault=elsewhere&" + query, "open?file=missing.md",
      "open?" + query + "&file=other", "open?" + query + "&x=y",
      "open?file=..%2Fa.md", "open?file=%FF", "open?file=%2Fa.md",
    ]) await openDiagramLink(app, "obsidian://" + uri);
    expect(openFile).not.toHaveBeenCalled();
    await openDiagramLink(app, "obsidian://open?" + query);
    expect(openFile).toHaveBeenCalledExactlyOnceWith(file);
    await openDiagramLink(app, "obsidian://open?vault=" + name + "&" + query);
    expect(openFile).toHaveBeenCalledTimes(2);
  }
});
