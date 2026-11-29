/**
 * CSS scrub shared by every ship path of an SVG style element: the export
 * runner (mermaidRuntime.ts embeds this function's source into the browser
 * script) and the Node renderer's user-SVG sanitizer (nodeRenderer.ts).
 *
 * Mermaid 12 renders SVG without fill attributes — the diagram's colors
 * live in one <style> element that legitimately holds selectors,
 * declarations and @keyframes, so removing the element wholesale paints
 * every diagram default-black. The scrub keeps that CSS but strips
 * everything a style element could use to fetch or leak: url( references,
 * @import rules, backslash escape sequences and script schemes. Removals
 * never cross ; { } boundaries, so the CSS stays structurally balanced, and
 * the do-while re-runs until stable because deleting a backslash or a
 * comment can re-assemble a token (ur\l( → url().
 *
 * The function body must stay plain JavaScript: it is serialized into the
 * browser bundle via Function.prototype.toString().
 */
export function scrubStyleCss(text: string): string {
  let prev;
  do {
    prev = text;
    text = text
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/\\/g, "")
      .replace(/@import\b[^;{}]*;?/gi, "")
      .replace(/[^;{}]*url\s*\([^;{}]*/gi, "")
      .replace(/(?:javascript|vbscript)\s*:/gi, "");
  } while (text !== prev);
  return text;
}
