import * as pdfjs from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { jsPDF } from "jspdf";
pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
export const MAX_PDF_PAGES = 40;

// Render each PDF page to a JPEG data URL (stays well under the upload limit).
export async function renderPdf(file, onPage) {
  const doc = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
  if (doc.numPages > MAX_PDF_PAGES) throw new Error("pdf_big");
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const vp = page.getViewport({ scale: 1.5 });
    const c = document.createElement("canvas"); c.width = vp.width; c.height = vp.height;
    const ctx = c.getContext("2d"); ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height);
    await page.render({ canvasContext: ctx, viewport: vp }).promise;
    await onPage(i, c.toDataURL("image/jpeg", 0.85), vp.width / 1.5, vp.height / 1.5);
  }
}

let mjPromise;
async function mathjax() {
  if (!mjPromise) mjPromise = (async () => {
    window.MathJax = { startup: { typeset: false }, svg: { fontCache: "none" } };
    await new Promise((res, rej) => { const sc = document.createElement("script"); sc.src = "/vendor/mathjax-tex-svg.js"; sc.onload = res; sc.onerror = rej; document.head.appendChild(sc); });
    await window.MathJax.startup.promise;
    return window.MathJax;
  })();
  return mjPromise;
}

// LaTeX -> SVG data URL with pixel size and customizable ink color & scale.
export async function latexToSvg(tex, { color = "#0f172a", scale = 1 } = {}) {
  const MJ = await mathjax();
  const node = MJ.tex2svg(tex, { display: true });
  if (node.querySelector("[data-mjx-error], merror")) throw new Error("latex_bad");
  const svg = node.querySelector("svg");
  const ex = (a) => parseFloat(svg.getAttribute(a)) * 9 * scale;
  const w = Math.max(16, ex("width")), h = Math.max(16, ex("height"));
  svg.setAttribute("width", w);
  svg.setAttribute("height", h);
  svg.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  const xml = new XMLSerializer().serializeToString(svg).replace(/currentColor/g, color);
  return {
    dataURL: "data:image/svg+xml;base64," + btoa(unescape(encodeURIComponent(xml))),
    width: w,
    height: h,
  };
}

const blobToDataURL = (b) => new Promise((r) => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(b); });
export async function exportPagesPdf(pages, exportToBlob, files, name) {
  let pdf = null;
  for (const p of pages) {
    const els = p.elements.filter((e) => !e.isDeleted);
    if (!els.length) { continue; }
    const blob = await exportToBlob({ elements: els, appState: { exportBackground: true, viewBackgroundColor: "#ffffff" }, files, mimeType: "image/png" });
    const url = await blobToDataURL(blob);
    const img = await new Promise((r) => { const i = new Image(); i.onload = () => r(i); i.src = url; });
    const orient = img.width >= img.height ? "l" : "p";
    if (!pdf) pdf = new jsPDF({ orientation: orient, unit: "px", format: [img.width, img.height], hotfixes: ["px_scaling"] });
    else pdf.addPage([img.width, img.height], orient);
    pdf.addImage(url, "PNG", 0, 0, img.width, img.height);
  }
  if (!pdf) return false;
  pdf.save(`${name || "board"}.pdf`); return true;
}
