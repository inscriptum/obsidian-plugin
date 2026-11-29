import assert from "node:assert/strict";
import { JSDOM } from "jsdom";

const dom = new JSDOM("<!doctype html><html><body></body></html>");
for (const key of ["window", "document", "navigator", "DOMParser", "XMLSerializer", "Node", "Element", "HTMLElement", "DocumentFragment", "MutationObserver", "customElements", "NodeFilter"]) {
  Object.defineProperty(globalThis, key, { value: dom.window[key], configurable: true });
}
const { exportDocument } = await import("../../dist/export-core/core.mjs");
const doc = { type: "noteDoc", content: [{ type: "paragraph", content: [{ type: "text", text: "Node export" }] }] };
const result = await exportDocument({ title: "Node", created: "2026-01-01T00:00:00Z", modified: "2026-01-01T00:00:00Z", pages: [{ document: doc, title: "Node", order: 0 }] }, { resolveImage: () => null });
assert.match(result.html, /Node export/);
assert.equal(result.droppedDiagrams, 0);
dom.window.close();
console.log("Portable Node export passed");
