import { exportToBlob } from "@excalidraw/excalidraw";
import type { BinaryFiles } from "@excalidraw/excalidraw/types";
import { jsPDF } from "jspdf";

type ExportElements = Parameters<typeof exportToBlob>[0]["elements"];

export type PageExport = { name: string; elements: readonly unknown[]; files: BinaryFiles };

async function pageToPng(page: PageExport): Promise<Blob> {
  const visible = page.elements.filter((el) => (el as { isDeleted?: boolean }).isDeleted !== true);
  return exportToBlob({
    elements: visible as unknown as ExportElements,
    files: page.files,
    mimeType: "image/png",
    exportPadding: 24,
    appState: { exportBackground: true, viewBackgroundColor: "#ffffff", exportScale: 2 },
  });
}

function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

function safeName(name: string) {
  return name.replace(/[\\/:*?"<>|]+/g, "-").trim() || "page";
}

export async function exportPagesAsPng(roomName: string, pages: PageExport[]) {
  for (const [i, page] of pages.entries()) {
    download(await pageToPng(page), `${safeName(roomName)} - ${i + 1} ${safeName(page.name)}.png`);
  }
}

export async function exportPagesAsPdf(roomName: string, pages: PageExport[]) {
  let doc: jsPDF | null = null;
  for (const page of pages) {
    const blob = await pageToPng(page);
    const bitmap = await createImageBitmap(blob);
    const w = Math.max(bitmap.width / 2, 1);
    const h = Math.max(bitmap.height / 2, 1);
    bitmap.close();
    const orientation = w >= h ? "landscape" : "portrait";
    if (!doc) doc = new jsPDF({ unit: "px", format: [w, h], orientation, hotfixes: ["px_scaling"] });
    else doc.addPage([w, h], orientation);
    const bytes = new Uint8Array(await blob.arrayBuffer());
    doc.addImage(bytes, "PNG", 0, 0, w, h);
  }
  if (doc) doc.save(`${safeName(roomName)}.pdf`);
}
