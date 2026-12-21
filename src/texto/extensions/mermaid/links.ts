// Strict Mermaid removes custom protocols. Carry an opaque token through
// rendering so Mermaid itself binds the link to the right shape.
export function prepareLinks(source: string) {
  const prefix = `https://${crypto.getRandomValues(new Uint32Array(4)).join("-")}.invalid/`;
  const targets = new Map<string, string>();
  const code = source.replace(/obsidian:\/\/[^\s"'<>]+/gi, (uri, offset: number) => {
    const before = source.slice(source.lastIndexOf("\n", offset) + 1, offset);
    const ticket = /\bticketBaseUrl["']?\s*:\s*["']?$/i.test(before);
    const directive = /(?:^|;)\s*(?:click|link|links)\s+[^\n]*[\s:"']$/i.test(before);
    if (!ticket && !directive) return uri;
    const key = prefix + targets.size;
    // A broken template must never send every card to the same file.
    if (ticket && uri.split("#TICKET#").length !== 2) return key;
    targets.set(key, uri);
    return key + (uri.includes("#TICKET#") ? "/#TICKET#" : "");
  });

  function bind(root: Element) {
    const links = new WeakMap<Element, string>();
    const attach = (element: Element, uri: string) => {
      links.set(element, uri);
      element.setAttribute("cursor", "pointer");
    };
    for (const a of root.querySelectorAll("a")) {
      const href = a.getAttribute("href") ?? a.getAttribute("xlink:href") ?? "";
      if (!href.startsWith(prefix) && isNativeLink(href)) {
        a.removeAttribute("xlink:href");
        a.setAttribute("href", href);
        continue;
      }
      a.removeAttribute("href");
      a.removeAttribute("xlink:href");
      if (!href.startsWith(prefix)) continue;
      const [index, ticket, ...extra] = href.slice(prefix.length).split("/");
      const template = targets.get(prefix + index);
      if (!template || extra.length || (!template.includes("#TICKET#") && ticket != null)) continue;
      if (template.includes("#TICKET#") && (!ticket || !/^[\w.-]+$/.test(ticket))) continue;
      attach(a, template.replace("#TICKET#", ticket ?? ""));
      a.closest(".actorPopupMenu")?.setAttribute("display", "block");
    }
    // Gantt emits task IDs but only builds anchors in sandbox mode.
    if (/^\s*gantt\s*$/m.test(code)) {
      for (const match of code.matchAll(/^\s*click\s+([\w.-]+)\s+href\s+"([^"]+)"/gm)) {
        const uri = targets.get(match[2]);
        if (!uri) continue;
        for (const el of root.querySelectorAll("rect[id],text[id]")) {
          if (el.id === root.id + "-" + match[1] + (el.localName === "text" ? "-text" : "")) attach(el, uri);
        }
      }
    }
    return (target: EventTarget | null) => {
      for (let el = target instanceof Element ? target : null; el && el !== root; el = el.parentElement) {
        const uri = links.get(el);
        if (uri) return uri;
      }
      return null;
    };
  }
  return { code, bind };
}

// Resolve against a web origin only for protocol checking. Keep the original
// relative address in the SVG, including in the lightbox clone.
function isNativeLink(href: string): boolean {
  if (!href.trim()) return false;
  try {
    const { protocol } = new URL(href, "https://example.invalid/");
    return protocol === "https:" || protocol === "http:" || protocol === "mailto:";
  } catch {
    return false;
  }
}
