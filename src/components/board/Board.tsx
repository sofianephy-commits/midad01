import { useCallback, useEffect, useRef, useState, type MutableRefObject } from "react";
import { CaptureUpdateAction, Excalidraw } from "@excalidraw/excalidraw";
import type { BinaryFileData, BinaryFiles, ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import "@excalidraw/excalidraw/index.css";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";
import { mergeRemote } from "@/lib/board-sync";
import { useI18n } from "@/lib/i18n";
import { fetchPageElements } from "@/lib/rooms";
import { cachedFile, downloadFile, imageFileIds, isStored, rememberFile, uploadFile } from "./files";

export type SaveState = "saved" | "saving" | "offline" | "denied";
export type ConnState = "connected" | "reconnecting";

export type BoardHandle = {
  /** Sends every pending change; resolves false when the server could not be reached. */
  flush: () => Promise<boolean>;
  getElements: () => readonly ExcalidrawElement[];
  getFiles: () => BinaryFiles;
  usePen: () => void;
  useHighlighter: () => void;
  toggleGrid: () => boolean;
  toggleSnap: () => boolean;
};

type Props = {
  roomId: string;
  pageId: string;
  canEdit: boolean;
  handleRef: MutableRefObject<BoardHandle | null>;
  onSaveState: (state: SaveState) => void;
  onConnState: (state: ConnState) => void;
};

type SceneUpdate = Parameters<ExcalidrawImperativeAPI["updateScene"]>[0];

export default function Board({ roomId, pageId, canEdit, handleRef, onSaveState, onConnState }: Props) {
  const { t, lang } = useI18n();
  const [initial, setInitial] = useState<ExcalidrawElement[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  const apiRef = useRef<ExcalidrawImperativeAPI | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const lastSeen = useRef(new Map<string, number>());
  const pending = useRef(new Map<string, ExcalidrawElement>());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flushing = useRef<Promise<boolean> | null>(null);
  const canEditRef = useRef(canEdit);
  canEditRef.current = canEdit;
  const saveStateRef = useRef(onSaveState);
  saveStateRef.current = onSaveState;
  const connStateRef = useRef(onConnState);
  connStateRef.current = onConnState;
  const tRef = useRef(t);
  tRef.current = t;

  const ensureFiles = useCallback(
    (elements: readonly unknown[]) => {
      const api = apiRef.current;
      if (!api) return;
      const have = api.getFiles();
      for (const id of imageFileIds(elements)) {
        if (have[id]) continue;
        const hit = cachedFile(id);
        if (hit) {
          api.addFiles([hit]);
          continue;
        }
        void downloadFile(roomId, id).then((file) => {
          if (file) apiRef.current?.addFiles([file]);
        });
      }
    },
    [roomId],
  );

  const applyRemote = useCallback(
    (remote: ExcalidrawElement[]) => {
      const api = apiRef.current;
      if (!api || remote.length === 0) return;
      const state = api.getAppState();
      const busy = new Set<string>();
      if (state.editingTextElement) busy.add(state.editingTextElement.id);
      if (state.newElement) busy.add(state.newElement.id);
      if (state.resizingElement) busy.add(state.resizingElement.id);
      if (state.selectedElementsAreBeingDragged) {
        for (const id of Object.keys(state.selectedElementIds)) busy.add(id);
      }
      const { elements, changed } = mergeRemote(api.getSceneElementsIncludingDeleted(), remote, busy);
      if (!changed) return;
      for (const el of elements) {
        lastSeen.current.set(el.id, Math.max(lastSeen.current.get(el.id) ?? 0, el.version));
      }
      // Remote changes never enter this user's undo history, so undo cannot cancel other people's work.
      api.updateScene({ elements, captureUpdate: CaptureUpdateAction.NEVER } as SceneUpdate);
      ensureFiles(elements);
    },
    [ensureFiles],
  );

  const resync = useCallback(async () => {
    try {
      const rows = await fetchPageElements(pageId);
      applyRemote(rows as unknown as ExcalidrawElement[]);
    } catch {
      /* the next reconnect retries */
    }
  }, [pageId, applyRemote]);

  const flush = useCallback((): Promise<boolean> => {
    if (flushing.current) return flushing.current;
    const run = (async () => {
      while (pending.current.size > 0) {
        const batch = [...pending.current.values()].slice(0, 500);
        saveStateRef.current("saving");
        const { error } = await supabase.rpc("save_elements", {
          _page_id: pageId,
          _elements: batch as unknown as Json,
        });
        if (error) {
          if (error.code === "42501" || error.code === "P0002") {
            // The server refused the edit: drop it and show what is really saved.
            pending.current.clear();
            lastSeen.current.clear();
            saveStateRef.current("denied");
            toast.error(tRef.current("denied"));
            await resync();
            return true;
          }
          saveStateRef.current("offline");
          if (!timer.current) {
            timer.current = setTimeout(() => {
              timer.current = null;
              void flush();
            }, 3000);
          }
          return false;
        }
        for (const el of batch) {
          if (pending.current.get(el.id)?.version === el.version) pending.current.delete(el.id);
        }
      }
      saveStateRef.current("saved");
      return true;
    })().finally(() => {
      flushing.current = null;
    });
    flushing.current = run;
    return run;
  }, [pageId, resync]);

  // Load the saved page.
  useEffect(() => {
    let cancelled = false;
    setLoadError(false);
    fetchPageElements(pageId)
      .then((rows) => {
        if (cancelled) return;
        const elements = rows as unknown as ExcalidrawElement[];
        for (const el of elements) lastSeen.current.set(el.id, el.version);
        setInitial(elements);
        saveStateRef.current("saved");
      })
      .catch(() => {
        if (!cancelled) setLoadError(true);
      });
    return () => {
      cancelled = true;
    };
  }, [pageId, attempt]);

  // Live changes from other people on this page.
  useEffect(() => {
    if (!initial) return;
    let subscribedBefore = false;
    let buffer: ExcalidrawElement[] = [];
    let frame = 0;
    const drain = () => {
      frame = 0;
      const batch = buffer;
      buffer = [];
      applyRemote(batch);
    };
    const onRow = (payload: { new: unknown }) => {
      const data = (payload.new as { data?: unknown }).data;
      if (data && typeof data === "object") {
        buffer.push(data as ExcalidrawElement);
        if (!frame) frame = requestAnimationFrame(drain);
      } else {
        void resync(); // oversized rows arrive without their content
      }
    };
    const filter = `page_id=eq.${pageId}`;
    const channel = supabase
      .channel(`page-${pageId}-${Math.random().toString(36).slice(2)}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "page_elements", filter }, onRow)
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "page_elements", filter }, onRow)
      .subscribe((status) => {
        if (status === "SUBSCRIBED") {
          connStateRef.current("connected");
          // Events missed while disconnected are not replayed: fetch, then send what we still hold.
          if (subscribedBefore) void resync().then(() => flush());
          subscribedBefore = true;
        } else {
          connStateRef.current("reconnecting");
        }
      });
    const onOnline = () => void resync().then(() => flush());
    const onOffline = () => connStateRef.current("reconnecting");
    const onHide = () => {
      if (document.visibilityState === "hidden") void flush();
    };
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    document.addEventListener("visibilitychange", onHide);
    return () => {
      if (frame) cancelAnimationFrame(frame);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      document.removeEventListener("visibilitychange", onHide);
      void supabase.removeChannel(channel);
    };
  }, [initial, pageId, applyRemote, resync, flush]);

  // Send whatever is left when leaving the page.
  useEffect(() => {
    return () => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
      void flush();
    };
  }, [flush]);

  // Losing edit rights mid-stroke: drop unsent changes and restore the saved state.
  useEffect(() => {
    if (canEdit || !initial) return;
    pending.current.clear();
    void resync();
  }, [canEdit, initial, resync]);

  const handleChange = useCallback(
    (elements: readonly ExcalidrawElement[], _state: unknown, files: BinaryFiles) => {
      let queued = false;
      let visible = 0;
      for (const el of elements) {
        if (!el.isDeleted) visible++;
        const seen = lastSeen.current.get(el.id);
        if (seen !== undefined && el.version <= seen) continue;
        lastSeen.current.set(el.id, el.version);
        if (canEditRef.current) {
          pending.current.set(el.id, el);
          queued = true;
        }
      }
      containerRef.current?.setAttribute("data-elements", String(visible));
      if (queued) {
        saveStateRef.current("saving");
        if (!timer.current) {
          timer.current = setTimeout(() => {
            timer.current = null;
            void flush();
          }, 350);
        }
      }
      if (canEditRef.current) {
        for (const file of Object.values(files) as BinaryFileData[]) {
          if (cachedFile(file.id) || isStored(file.id)) continue;
          rememberFile(file, false);
          void uploadFile(roomId, file).then((err) => {
            if (err === "too_large") toast.error(tRef.current("fileTooLarge"));
            else if (err === "bad_type") toast.error(tRef.current("fileTypeNotAllowed"));
            else if (err) toast.error(tRef.current("uploadFailed"));
          });
        }
      }
    },
    [flush, roomId],
  );

  useEffect(() => {
    handleRef.current = {
      flush,
      getElements: () => apiRef.current?.getSceneElementsIncludingDeleted() ?? [],
      getFiles: () => apiRef.current?.getFiles() ?? ({} as BinaryFiles),
      usePen: () => {
        const api = apiRef.current;
        if (!api) return;
        api.setActiveTool({ type: "freedraw" });
        api.updateScene({
          appState: { currentItemOpacity: 100, currentItemStrokeWidth: 1, currentItemStrokeColor: "#1e1e1e" },
        } as SceneUpdate);
      },
      useHighlighter: () => {
        const api = apiRef.current;
        if (!api) return;
        api.setActiveTool({ type: "freedraw" });
        api.updateScene({
          appState: { currentItemOpacity: 40, currentItemStrokeWidth: 4, currentItemStrokeColor: "#f08c00" },
        } as SceneUpdate);
      },
      toggleGrid: () => {
        const api = apiRef.current;
        if (!api) return false;
        const next = !api.getAppState().gridModeEnabled;
        api.updateScene({ appState: { gridModeEnabled: next } } as SceneUpdate);
        return next;
      },
      toggleSnap: () => {
        const api = apiRef.current;
        if (!api) return false;
        const next = !api.getAppState().objectsSnapModeEnabled;
        api.updateScene({ appState: { objectsSnapModeEnabled: next } } as SceneUpdate);
        return next;
      },
    };
    return () => {
      handleRef.current = null;
    };
  }, [flush, handleRef]);

  if (loadError) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
        <p className="text-sm text-muted-foreground">{t("loadFailed")}</p>
        <Button type="button" variant="outline" onClick={() => setAttempt((n) => n + 1)}>
          {t("retry")}
        </Button>
      </div>
    );
  }
  if (!initial) {
    return (
      <div className="flex h-full items-center justify-center text-sm text-muted-foreground" role="status">
        {t("loading")}
      </div>
    );
  }

  const initialFiles: Record<string, BinaryFileData> = {};
  for (const id of imageFileIds(initial)) {
    const hit = cachedFile(id);
    if (hit) initialFiles[id] = hit;
  }

  return (
    // The drawing surface keeps its own left-to-right layout so numbers and equations read correctly.
    <div
      ref={containerRef}
      className="h-full w-full"
      data-testid="board"
      data-elements={initial.filter((el) => !el.isDeleted).length}
    >
      <Excalidraw
        excalidrawAPI={(api) => {
          apiRef.current = api;
          ensureFiles(initial);
        }}
        initialData={{
          elements: initial,
          files: initialFiles as BinaryFiles,
          appState: { viewBackgroundColor: "#ffffff" },
          scrollToContent: true,
        }}
        onChange={handleChange}
        viewModeEnabled={!canEdit}
        langCode={lang === "ar" ? "ar-SA" : "en"}
        UIOptions={{
          canvasActions: { loadScene: false, saveToActiveFile: false, toggleTheme: false, export: false },
        }}
      />
    </div>
  );
}
