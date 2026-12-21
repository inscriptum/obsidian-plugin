/** Self-contained: the website embeds these same functions without Obsidian. */
export function fadeFoldContent(content: Element): Animation {
  return content.animate(
    [{ opacity: 1 }, { opacity: 0 }],
    { duration: 110, easing: "ease-out", fill: "forwards" },
  );
}

export const FOLD_MORPH_MS = 280;

export function animateFold(body: Element, content: Element, from: number, to: number, duration: number): Animation {
  const height = body.animate(
    [{ height: from + "px" }, { height: to + "px" }],
    { duration, easing: "cubic-bezier(0.25, 0.8, 0.25, 1)" },
  );
  content.animate(
    [{ opacity: 0, transform: "translateY(6px)" }, { opacity: 1, transform: "none" }],
    { duration, easing: "ease-out" },
  );
  return height;
}
