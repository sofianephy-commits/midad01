import { liteAdaptor } from "mathjax-full/js/adaptors/liteAdaptor.js";
import { RegisterHTMLHandler } from "mathjax-full/js/handlers/html.js";
import { AllPackages } from "mathjax-full/js/input/tex/AllPackages.js";
import { TeX } from "mathjax-full/js/input/tex.js";
import { mathjax } from "mathjax-full/js/mathjax.js";
import { SVG } from "mathjax-full/js/output/svg.js";

const adaptor = liteAdaptor();
RegisterHTMLHandler(adaptor);
const doc = mathjax.document("", {
  InputJax: new TeX({ packages: AllPackages }),
  OutputJax: new SVG({ fontCache: "none" }),
});

const PX_PER_EX = 11;

export type LatexResult =
  | { ok: true; dataURL: string; svg: string; width: number; height: number }
  | { ok: false; error: string };

/** Renders LaTeX to a standalone SVG image the board can store like any other picture. */
export function renderLatex(source: string): LatexResult {
  const container = doc.convert(source, { display: true });
  const svgNode = adaptor.firstChild(container);
  if (!svgNode) return { ok: false, error: "empty" };
  const html = adaptor.outerHTML(svgNode as Parameters<typeof adaptor.outerHTML>[0]);
  const failed = /data-mjx-error="([^"]*)"/.exec(html);
  if (failed) return { ok: false, error: failed[1] ?? "error" };
  const el = svgNode as Parameters<typeof adaptor.getAttribute>[0];
  const width = Math.max(Math.round(parseFloat(adaptor.getAttribute(el, "width")) * PX_PER_EX), 8);
  const height = Math.max(Math.round(parseFloat(adaptor.getAttribute(el, "height")) * PX_PER_EX), 8);
  if (!Number.isFinite(width) || !Number.isFinite(height)) return { ok: false, error: "size" };
  adaptor.setAttribute(el, "width", `${width}px`);
  adaptor.setAttribute(el, "height", `${height}px`);
  adaptor.removeAttribute(el, "style");
  const svg = adaptor.outerHTML(el);
  const bytes = new TextEncoder().encode(svg);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return { ok: true, svg, width, height, dataURL: `data:image/svg+xml;base64,${btoa(binary)}` };
}
