/**
 * Names the serialization stack reads off the ambient global object: at
 * import time (lit-html reads `window`, the lit element factories read
 * `HTMLElement`) and during rendering (ProseMirror renderHTML helpers, the
 * post-process DOMParser). Everything the jsdom window provides is copied
 * onto globalThis for the duration of a Node-side render and restored
 * afterwards. Shared by the Node renderer and the headless schema-artifact
 * generator.
 */
export const BROWSER_GLOBAL_NAMES = [
  "window",
  "document",
  "DOMParser",
  "XMLSerializer",
  "HTMLElement",
  "HTMLInputElement",
  "HTMLTextAreaElement",
  "Element",
  "SVGElement",
  "Node",
  "Text",
  "Comment",
  "DocumentFragment",
  "Document",
  "DocumentType",
  "Attr",
  "NamedNodeMap",
  "NodeFilter",
  "NodeList",
  "HTMLCollection",
  "HTMLTemplateElement",
  "HTMLAnchorElement",
  "HTMLImageElement",
  "SVGGraphicsElement",
  "CSSStyleSheet",
  "Range",
  "customElements",
  "Event",
  "CustomEvent",
  "KeyboardEvent",
  "MouseEvent",
  "InputEvent",
  "UIEvent",
  "FocusEvent",
  "Blob",
  "File",
  "CSSStyleDeclaration",
  "MutationObserver",
  "getComputedStyle",
  "requestAnimationFrame",
  "cancelAnimationFrame",
  "navigator",
];

export function installBrowserGlobals(window: unknown): () => void {
  const previous = new Map<string, PropertyDescriptor | undefined>();
  const setGlobal = (name: string, value: unknown): void => {
    // Some globals (Node's `navigator`) are getter-only accessors: plain
    // assignment throws, so every install goes through defineProperty and
    // the restore puts the exact original descriptor back.
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, name);
    previous.set(name, descriptor);
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  };
  const windowTarget = window as Record<string, unknown>;
  for (const name of BROWSER_GLOBAL_NAMES) {
    const value = windowTarget[name];
    if (value === undefined) continue;
    setGlobal(name, value);
  }
  return () => {
    for (const [name, descriptor] of previous) {
      if (descriptor == null) {
        delete (globalThis as unknown as Record<string, unknown>)[name];
      } else {
        Object.defineProperty(globalThis, name, descriptor);
      }
    }
  };
}
