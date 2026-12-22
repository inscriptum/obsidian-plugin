import { svgElement } from "../../core/helpers/svgElement";

/** Build in the caller's document (editor window or headless export DOM). */
export function createTaskCheck(doc: Document): SVGSVGElement {
  const icon = svgElement(doc, "svg", {
    class: "texto-task-check", viewBox: "0 0 16 16", fill: "none", "aria-hidden": "true",
  });
  icon.append(
    svgElement(doc, "rect", {
      class: "texto-task-check__box", x: "0.5", y: "0.5", width: "15", height: "15",
      rx: "4.5", "stroke-width": "1",
    }),
    svgElement(doc, "path", {
      class: "texto-task-check__mark", d: "M4.8 8L7.1 10.3L11.7 3.4", fill: "none",
      "stroke-width": "1.5", "stroke-linecap": "round", "stroke-linejoin": "round",
    }),
  );
  return icon;
}
