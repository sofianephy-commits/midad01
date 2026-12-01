import { createFileRoute, Link, notFound, useRouter, type ErrorComponentProps } from "@tanstack/react-router";
import { useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { ArrowRight, Check, CloudOff, Eye, Highlighter, Loader2, MoreHorizontal, PenLine, Users, Wifi, WifiOff, X } from "lucide-react";
import { toast } from "sonner";
import type { BoardHandle, ConnState, SaveState } from "@/components/board/Board";
import { PagesBar } from "@/components/board/PagesBar";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { supabase } from "@/integrations/supabase/client";
import { roleCanEdit } from "@/lib/board-sync";
import { useI18n, type TranslationKey } from "@/lib/i18n";
import {
  copyInviteLink,
  createPage,
  fetchPageElements,
  membersQuery,
  pagesQuery,
  roomQuery,
  saveElements,
  type RoomPage,
} from "@/lib/rooms";
import { cn } from "@/lib/utils";

const Board = lazy(() => import("@/components/board/Board"));

export const Route = createFileRoute("/_authenticated/room/$roomId")({
  head: () => ({
    meta: [
      { title: "السبورة — مِداد" },
      { name: "description", content: "غرفة سبورة تفاعلية في مِداد." },
      { property: "og:title", content: "السبورة — مِداد" },
      { property: "og:description", content: "غرفة سبورة تفاعلية في مِداد." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "robots", content: "noindex" },
    ],
  }),
  loader: async ({ context, params }) => {
    if (!/^[0-9a-f-]{36}$/i.test(params.roomId)) throw notFound();
    const room = await context.queryClient.ensureQueryData(roomQuery(params.roomId));
    if (!room) throw notFound();
    await Promise.all([
      context.queryClient.ensureQueryData(pagesQuery(params.roomId)),
      context.queryClient.ensureQueryData(membersQuery(params.roomId)),
    ]);
    return null;
  },
  errorComponent: RoomError,
  notFoundComponent: RoomNotFound,
  component: RoomPageView,
});

function RoomNotFound() {
  const { t } = useI18n();
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 p-6 text-center">
      <p className="text-base text-foreground">{t("roomNotFound")}</p>
      <Button asChild variant="outline">
        <Link to="/rooms">{t("backToRooms")}</Link>
      </Button>
    </div>
  );
}

function RoomError({ reset }: ErrorComponentProps) {
  const { t } = useI18n();
  const router = useRouter();
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-3 p-6 text-center">
      <p className="text-sm text-muted-foreground">{t("loadFailed")}</p>
      <Button
        type="button"
        variant="outline"
        onClick={() => {
          void router.invalidate();
          reset();
        }}
      >
        {t("retry")}
      </Button>
    </div>
  );
}

const ROLE_KEYS: Record<string, TranslationKey> = {
  owner: "owner",
  host: "host",
  cohost: "cohost",
  participant: "participant",
  viewer: "viewer",
};

function RoomPageView() {
  const { t, toggle, dir } = useI18n();
  const { roomId } = Route.useParams();
  const { user } = Route.useRouteContext();
  const queryClient = useQueryClient();
  const { data: room } = useSuspenseQuery(roomQuery(roomId));
  const { data: pages } = useSuspenseQuery(pagesQuery(roomId));
  const { data: members } = useSuspenseQuery(membersQuery(roomId));

  const myRole = members.find((m) => m.user_id === user.id)?.role ?? null;
  const canEdit = roleCanEdit(myRole);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const current = pages.find((p) => p.id === selectedId) ?? pages[0] ?? null;
  const [saveState, setSaveState] = useState<SaveState>("saved");
  const [connState, setConnState] = useState<ConnState>("connected");
  const [peopleOpen, setPeopleOpen] = useState(false);
  const [working, setWorking] = useState(false);
  const boardRef = useRef<BoardHandle | null>(null);
  const fileInput = useRef<HTMLInputElement | null>(null);

  const refreshPages = useCallback(
    () => queryClient.invalidateQueries({ queryKey: ["room-pages", roomId] }),
    [queryClient, roomId],
  );

  const refreshMembers = useCallback(
    () => queryClient.invalidateQueries({ queryKey: ["room-members", roomId] }),
    [queryClient, roomId],
  );

  // Pages and membership changed by anyone in the room.
  useEffect(() => {
    const filter = `room_id=eq.${roomId}`;
    const channel = supabase
      .channel(`pages-${roomId}-${Math.random().toString(36).slice(2)}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "room_pages", filter }, () => void refreshPages())
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "room_pages", filter }, () => void refreshPages())
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "room_members", filter }, () => void refreshMembers())
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "room_members", filter }, () => void refreshMembers())
      .subscribe((status) => {
        if (status !== "SUBSCRIBED") return;
        void refreshPages();
        void refreshMembers();
      });
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [roomId, refreshPages, refreshMembers]);

  async function guarded(action: () => Promise<void>) {
    try {
      await action();
    } catch {
      toast.error(t("genericError"));
    }
  }

  const selectPage = (id: string) =>
    guarded(async () => {
      await boardRef.current?.flush();
      setSelectedId(id);
    });

  const nextPosition = () => pages.reduce((max, p) => Math.max(max, p.position), -1) + 1;

  const addPage = () =>
    guarded(async () => {
      await boardRef.current?.flush();
      const page = await createPage(roomId, user.id, t("pageN", { n: pages.length + 1 }), nextPosition());
      await refreshPages();
      setSelectedId(page.id);
    });

  const renamePage = (page: RoomPage, name: string) =>
    guarded(async () => {
      const { error } = await supabase.from("room_pages").update({ name }).eq("id", page.id);
      if (error) throw error;
      await refreshPages();
    });

  const duplicatePage = (page: RoomPage) =>
    guarded(async () => {
      await boardRef.current?.flush();
      const rows = await fetchPageElements(page.id);
      const copy = await createPage(roomId, user.id, t("copyOf", { name: page.name }).slice(0, 80), nextPosition());
      await saveElements(copy.id, rows);
      await refreshPages();
      setSelectedId(copy.id);
    });

  const movePage = (page: RoomPage, direction: -1 | 1) =>
    guarded(async () => {
      const order = [...pages];
      const from = order.findIndex((p) => p.id === page.id);
      const to = from + direction;
      const moved = order[from];
      const other = order[to];
      if (!moved || !other) return;
      order[from] = other;
      order[to] = moved;
      for (const [index, p] of order.entries()) {
        if (p.position === index) continue;
        const { error } = await supabase.from("room_pages").update({ position: index }).eq("id", p.id);
        if (error) throw error;
      }
      await refreshPages();
    });

  const deletePage = (page: RoomPage) =>
    guarded(async () => {
      const { error } = await supabase
        .from("room_pages")
        .update({ deleted_at: new Date().toISOString() })
        .eq("id", page.id);
      if (error) throw error;
      if (page.id === current?.id) setSelectedId(null);
      await refreshPages();
    });

  async function runExport(scope: "page" | "all", format: "png" | "pdf") {
    if (!current) return;
    setWorking(true);
    const toastId = toast.loading(t("exporting"));
    try {
      await boardRef.current?.flush();
      const [{ exportPagesAsPdf, exportPagesAsPng }, { loadFilesFor }] = await Promise.all([
        import("@/components/board/export"),
        import("@/components/board/files"),
      ]);
      const targets = scope === "page" ? [current] : pages;
      const exports = [];
      for (const page of targets) {
        const elements =
          page.id === current.id && boardRef.current
            ? boardRef.current.getElements()
            : await fetchPageElements(page.id);
        exports.push({ name: page.name, elements, files: await loadFilesFor(roomId, elements) });
      }
      if (format === "png") await exportPagesAsPng(room?.name ?? "board", exports);
      else await exportPagesAsPdf(room?.name ?? "board", exports);
      toast.dismiss(toastId);
    } catch {
      toast.error(t("exportFailed"), { id: toastId });
    } finally {
      setWorking(false);
    }
  }

  async function onPdfChosen(file: File | undefined) {
    if (!file) return;
    setWorking(true);
    const toastId = toast.loading(t("importingPdf", { n: 0, total: "…" }));
    try {
      await boardRef.current?.flush();
      const { importPdf } = await import("@/components/board/pdf-import");
      const result = await importPdf({
        roomId,
        userId: user.id,
        file,
        startPosition: nextPosition(),
        onProgress: (n, total) => toast.loading(t("importingPdf", { n, total }), { id: toastId }),
      });
      await refreshPages();
      if (result.ok) {
        setSelectedId(result.firstPageId);
        toast.success(t(result.truncated ? "pdfTooMany" : "pdfDone", { n: result.inserted }), { id: toastId });
      } else {
        const key: TranslationKey =
          result.reason === "too_large" ? "fileTooLarge" : result.reason === "bad_type" ? "fileTypeNotAllowed" : "uploadFailed";
        toast.error(t(key), { id: toastId });
      }
    } catch {
      toast.error(t("uploadFailed"), { id: toastId });
    } finally {
      setWorking(false);
      if (fileInput.current) fileInput.current.value = "";
    }
  }

  if (!room) return <RoomNotFound />;

  const status = !canEdit
    ? { icon: Eye, text: t("readOnly"), tone: "text-muted-foreground" }
    : saveState === "saved"
      ? { icon: Check, text: t("saved"), tone: "text-success" }
      : saveState === "saving"
        ? { icon: Loader2, text: t("saving"), tone: "text-muted-foreground" }
        : saveState === "offline"
          ? { icon: CloudOff, text: t("offlineSaving"), tone: "text-destructive" }
          : { icon: X, text: t("denied"), tone: "text-destructive" };
  const StatusIcon = status.icon;
  const ConnIcon = connState === "connected" ? Wifi : WifiOff;

  return (
    <div className="flex h-dvh flex-col bg-background">
      <header className="grid shrink-0 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 border-b bg-card px-2 py-1.5">
        <Button asChild variant="ghost" size="icon" aria-label={t("backToRooms")} title={t("backToRooms")}>
          <Link to="/rooms">
            <ArrowRight className={cn("size-4", dir === "ltr" && "rotate-180")} />
          </Link>
        </Button>
        <div className="flex min-w-0 items-center gap-3">
          <h1 className="truncate text-sm font-semibold text-foreground sm:text-base" dir="auto">
            {room.name}
          </h1>
          <span role="status" data-testid="save-status" title={status.text} className={cn("flex shrink-0 items-center gap-1 text-xs", status.tone)}>
            <StatusIcon className={cn("size-3.5", saveState === "saving" && canEdit && "animate-spin")} />
            <span className="hidden md:inline">{status.text}</span>
            <span className="sr-only md:hidden">{status.text}</span>
          </span>
          <span
            role="status"
            data-testid="conn-status"
            title={connState === "connected" ? t("connected") : t("reconnecting")}
            className={cn("flex shrink-0 items-center gap-1 text-xs", connState === "connected" ? "text-muted-foreground" : "text-destructive")}
          >
            <ConnIcon className="size-3.5" />
            <span className="hidden md:inline">{connState === "connected" ? t("connected") : t("reconnecting")}</span>
            <span className="sr-only md:hidden">{connState === "connected" ? t("connected") : t("reconnecting")}</span>
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-0.5">
          {canEdit ? (
            <>
              <Button type="button" variant="ghost" size="icon" aria-label={t("pen")} title={t("pen")} onClick={() => boardRef.current?.usePen()}>
                <PenLine className="size-4" />
              </Button>
              <Button type="button" variant="ghost" size="icon" aria-label={t("highlighter")} title={t("highlighter")} onClick={() => boardRef.current?.useHighlighter()}>
                <Highlighter className="size-4 text-highlight-foreground" />
              </Button>
            </>
          ) : null}
          <Button
            type="button"
            variant={peopleOpen ? "secondary" : "ghost"}
            size="sm"
            aria-expanded={peopleOpen}
            onClick={() => setPeopleOpen((v) => !v)}
          >
            <Users className="size-4" />
            <span className="hidden sm:inline">{t("peopleCount", { n: members.length })}</span>
            <span className="sr-only sm:hidden">{t("peopleCount", { n: members.length })}</span>
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button type="button" variant="ghost" size="icon" aria-label={t("more")} title={t("more")} disabled={working}>
                <MoreHorizontal className="size-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => void copyInviteLink(room.invite_token, t("inviteCopied"), t("copyFailed"))}>
                {t("copyInvite")}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => boardRef.current?.toggleGrid()}>{t("grid")}</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => boardRef.current?.toggleSnap()}>{t("snap")}</DropdownMenuItem>
              {canEdit ? (
                <DropdownMenuItem onSelect={() => fileInput.current?.click()}>{t("importPdf")}</DropdownMenuItem>
              ) : null}
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => void runExport("page", "png")}>{t("exportPagePng")}</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => void runExport("page", "pdf")}>{t("exportPagePdf")}</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => void runExport("all", "png")}>{t("exportAllPng")}</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => void runExport("all", "pdf")}>{t("exportAllPdf")}</DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={toggle}>{t("language")}</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>

      <input
        ref={fileInput}
        type="file"
        accept="application/pdf"
        className="hidden"
        data-testid="pdf-input"
        onChange={(e) => void onPdfChosen(e.target.files?.[0])}
      />

      <div className="relative flex min-h-0 flex-1">
        <main className="min-w-0 flex-1">
          {current ? (
            <Suspense fallback={<div className="flex h-full items-center justify-center text-sm text-muted-foreground">{t("loading")}</div>}>
              <Board
                key={current.id}
                roomId={roomId}
                pageId={current.id}
                canEdit={canEdit}
                handleRef={boardRef}
                onSaveState={setSaveState}
                onConnState={setConnState}
              />
            </Suspense>
          ) : (
            <div className="flex h-full flex-col items-center justify-center gap-3 text-sm text-muted-foreground">
              <p>{t("noPages")}</p>
              {canEdit ? (
                <Button type="button" onClick={() => void addPage()}>
                  {t("addPage")}
                </Button>
              ) : null}
            </div>
          )}
        </main>
        {peopleOpen ? (
          <aside
            aria-label={t("people")}
            className="absolute inset-y-0 end-0 z-20 w-64 max-w-[85vw] overflow-y-auto border-s bg-card p-3 shadow-soft md:static md:shadow-none"
          >
            <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
              <h2 className="truncate text-sm font-semibold text-foreground">{t("peopleCount", { n: members.length })}</h2>
              <Button type="button" variant="ghost" size="icon" aria-label={t("cancel")} onClick={() => setPeopleOpen(false)}>
                <X className="size-4" />
              </Button>
            </div>
            <ul className="mt-2 space-y-1">
              {members.map((m) => (
                <li key={m.user_id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-muted">
                  <span className="truncate text-foreground" dir="auto">
                    {m.profiles?.display_name || "—"}
                    {m.user_id === user.id ? <span className="text-muted-foreground"> ({t("you")})</span> : null}
                  </span>
                  <span className="shrink-0 rounded-full bg-accent px-2 py-0.5 text-xs text-accent-foreground">
                    {t(ROLE_KEYS[m.role] ?? "participant")}
                  </span>
                </li>
              ))}
            </ul>
          </aside>
        ) : null}
      </div>

      <PagesBar
        pages={pages}
        currentId={current?.id ?? null}
        canEdit={canEdit}
        onSelect={(id) => void selectPage(id)}
        onAdd={() => void addPage()}
        onRename={(page, name) => void renamePage(page, name)}
        onDuplicate={(page) => void duplicatePage(page)}
        onMove={(page, direction) => void movePage(page, direction)}
        onDelete={(page) => void deletePage(page)}
      />
    </div>
  );
}
