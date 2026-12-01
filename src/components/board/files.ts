import type { BinaryFileData, BinaryFiles } from "@excalidraw/excalidraw/types";
import { supabase } from "@/integrations/supabase/client";
import { FILES_BUCKET, MAX_UPLOAD_BYTES } from "@/lib/rooms";

// Per-tab cache of image data, so switching pages does not download again.
const cache = new Map<string, BinaryFileData>();
const stored = new Set<string>();
const inflight = new Map<string, Promise<BinaryFileData | null>>();

const ALLOWED = new Set(["image/png", "image/jpeg", "image/gif", "image/webp", "image/svg+xml"]);

export type UploadError = "too_large" | "bad_type" | "failed";

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error("read failed"));
    reader.readAsDataURL(blob);
  });
}

export function cachedFile(id: string): BinaryFileData | undefined {
  return cache.get(id);
}

export function rememberFile(file: BinaryFileData, isStored: boolean) {
  cache.set(file.id, file);
  if (isStored) stored.add(file.id);
}

export function isStored(id: string) {
  return stored.has(id);
}

export async function uploadBlob(roomId: string, fileId: string, blob: Blob): Promise<UploadError | null> {
  if (blob.size > MAX_UPLOAD_BYTES) return "too_large";
  if (!ALLOWED.has(blob.type)) return "bad_type";
  const { error } = await supabase.storage
    .from(FILES_BUCKET)
    .upload(`${roomId}/${fileId}`, blob, { contentType: blob.type, upsert: false });
  if (error && !/exist|duplicate/i.test(error.message)) return "failed";
  stored.add(fileId);
  return null;
}

export async function uploadFile(roomId: string, file: BinaryFileData): Promise<UploadError | null> {
  if (stored.has(file.id)) return null;
  const blob = await (await fetch(file.dataURL)).blob();
  return uploadBlob(roomId, file.id, blob);
}

export function downloadFile(roomId: string, fileId: string): Promise<BinaryFileData | null> {
  const hit = cache.get(fileId);
  if (hit) return Promise.resolve(hit);
  const running = inflight.get(fileId);
  if (running) return running;
  const task = (async () => {
    // The uploader may still be sending the file when its element arrives, so retry briefly.
    for (let attempt = 0; attempt < 4; attempt++) {
      const { data } = await supabase.storage.from(FILES_BUCKET).download(`${roomId}/${fileId}`);
      if (data) {
        const file = {
          id: fileId,
          dataURL: await blobToDataUrl(data),
          mimeType: data.type,
          created: Date.now(),
        } as unknown as BinaryFileData;
        rememberFile(file, true);
        return file;
      }
      await new Promise((r) => setTimeout(r, 1500));
    }
    return null;
  })().finally(() => inflight.delete(fileId));
  inflight.set(fileId, task);
  return task;
}

type MaybeImage = { type?: unknown; fileId?: unknown; isDeleted?: unknown };

export function imageFileIds(elements: readonly unknown[]): string[] {
  const ids = new Set<string>();
  for (const raw of elements) {
    const el = raw as MaybeImage;
    if (el.type === "image" && typeof el.fileId === "string" && el.isDeleted !== true) ids.add(el.fileId);
  }
  return [...ids];
}

export async function loadFilesFor(roomId: string, elements: readonly unknown[]): Promise<BinaryFiles> {
  const out: Record<string, BinaryFileData> = {};
  await Promise.all(
    imageFileIds(elements).map(async (id) => {
      const file = await downloadFile(roomId, id);
      if (file) out[id] = file;
    }),
  );
  return out as BinaryFiles;
}
