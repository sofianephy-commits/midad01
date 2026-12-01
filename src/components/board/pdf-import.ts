import { convertToExcalidrawElements } from "@excalidraw/excalidraw";
import * as pdfjs from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { createPage, MAX_PDF_PAGES, MAX_UPLOAD_BYTES, saveElements } from "@/lib/rooms";
import { uploadBlob, type UploadError } from "./files";

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

export type PdfImportResult =
  | { ok: true; firstPageId: string; inserted: number; truncated: boolean }
  | { ok: false; reason: UploadError };

type ImageSkeleton = Parameters<typeof convertToExcalidrawElements>[0];

/** Turns each PDF page into a board page with the page image locked in the background. */
export async function importPdf(opts: {
  roomId: string;
  userId: string;
  file: File;
  startPosition: number;
  onProgress: (done: number, total: number) => void;
}): Promise<PdfImportResult> {
  const { roomId, userId, file } = opts;
  if (file.size > MAX_UPLOAD_BYTES) return { ok: false, reason: "too_large" };
  if (file.type !== "application/pdf") return { ok: false, reason: "bad_type" };

  const pdf = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  const total = Math.min(pdf.numPages, MAX_PDF_PAGES);
  const base = file.name.replace(/\.pdf$/i, "").slice(0, 60) || "PDF";
  let firstPageId: string | null = null;

  for (let n = 1; n <= total; n++) {
    opts.onProgress(n - 1, total);
    const page = await pdf.getPage(n);
    const viewport = page.getViewport({ scale: 1.6 });
    const canvas = document.createElement("canvas");
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    const ctx = canvas.getContext("2d");
    if (!ctx) return { ok: false, reason: "failed" };
    await page.render({ canvas, canvasContext: ctx, viewport }).promise;
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
    if (!blob) return { ok: false, reason: "failed" };

    const fileId = crypto.randomUUID();
    const uploadError = await uploadBlob(roomId, fileId, blob);
    if (uploadError) return { ok: false, reason: uploadError };

    const created = await createPage(roomId, userId, `${base} ${n}`.slice(0, 80), opts.startPosition + n - 1);
    firstPageId ??= created.id;
    const elements = convertToExcalidrawElements([
      {
        type: "image",
        fileId,
        status: "saved",
        x: 0,
        y: 0,
        width: viewport.width / 1.6,
        height: viewport.height / 1.6,
        locked: true,
      },
    ] as unknown as ImageSkeleton);
    await saveElements(created.id, elements);
  }
  opts.onProgress(total, total);
  if (!firstPageId) return { ok: false, reason: "failed" };
  return { ok: true, firstPageId, inserted: total, truncated: pdf.numPages > total };
}
