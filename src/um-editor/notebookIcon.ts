import { svgElement } from "../texto/core/helpers/svgElement";

/** Both notebook views use the same hairline icons. The host handles rotation. */
export function notebookIcon(doc: Document, kind: "menu" | "close" | "chevron"): SVGSVGElement {
  const chevron = kind === "chevron";
  const size = chevron ? "44" : "38";
  const icon = svgElement(doc, "svg", {
    class: "icon-" + kind,
    width: size, height: size, viewBox: "0 0 24 24", fill: "none",
    stroke: "currentColor", "stroke-width": chevron ? "0.5" : "1",
    "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true",
  });
  if (chevron) {
    icon.append(svgElement(doc, "polyline", { points: "9 6 15 12 9 18" }));
  } else if (kind === "menu") {
    for (const y of ["6", "12", "18"]) {
      icon.append(svgElement(doc, "line", { x1: "4", y1: y, x2: "20", y2: y }));
    }
  } else {
    icon.append(
      svgElement(doc, "line", { x1: "17", y1: "7", x2: "7", y2: "17" }),
      svgElement(doc, "line", { x1: "7", y1: "7", x2: "17", y2: "17" }),
    );
  }
  return icon;
}
