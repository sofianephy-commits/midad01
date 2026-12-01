import { createFileRoute, Link, useNavigate, useRouter, type ErrorComponentProps } from "@tanstack/react-router";
import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Link2, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { AppHeader } from "@/components/AppHeader";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { useI18n } from "@/lib/i18n";
import { copyInviteLink, createPage, deleteRoomWithFiles, roomsQuery } from "@/lib/rooms";

export const Route = createFileRoute("/_authenticated/rooms")({
  head: () => ({
    meta: [
      { title: "غرفي — مِداد" },
      { name: "description", content: "أنشئ غرف السبورة وافتحها وشارك روابط الدعوة." },
      { property: "og:title", content: "غرفي — مِداد" },
      { property: "og:description", content: "أنشئ غرف السبورة وافتحها وشارك روابط الدعوة." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "robots", content: "noindex" },
    ],
  }),
  loader: ({ context }) => context.queryClient.ensureQueryData(roomsQuery()),
  errorComponent: RoomsError,
  notFoundComponent: () => <RoomsError />,
  component: RoomsPage,
});

function RoomsError({ reset }: Partial<ErrorComponentProps>) {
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
          reset?.();
        }}
      >
        {t("retry")}
      </Button>
    </div>
  );
}

type RoomRow = { id: string; name: string; owner_id: string; invite_token: string };

function RoomsPage() {
  const { t } = useI18n();
  const { user } = Route.useRouteContext();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { data: rooms } = useSuspenseQuery(roomsQuery());

  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState("");
  const [renaming, setRenaming] = useState<RoomRow | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [deleting, setDeleting] = useState<RoomRow | null>(null);

  const create = useMutation({
    mutationFn: async (roomName: string) => {
      const { data, error } = await supabase
        .from("rooms")
        .insert({ name: roomName, owner_id: user.id })
        .select("id")
        .single();
      if (error) throw error;
      await createPage(data.id, user.id, t("pageN", { n: 1 }), 0);
      return data.id;
    },
    onSuccess: async (roomId) => {
      await queryClient.invalidateQueries({ queryKey: ["rooms"] });
      setCreateOpen(false);
      setName("");
      await navigate({ to: "/room/$roomId", params: { roomId } });
    },
    onError: () => toast.error(t("genericError")),
  });

  const rename = useMutation({
    mutationFn: async (input: { id: string; name: string }) => {
      const { error } = await supabase.from("rooms").update({ name: input.name }).eq("id", input.id);
      if (error) throw error;
    },
    onSuccess: async (_d, input) => {
      await queryClient.invalidateQueries({ queryKey: ["rooms"] });
      await queryClient.invalidateQueries({ queryKey: ["room", input.id] });
      setRenaming(null);
      toast.success(t("roomRenamed"));
    },
    onError: () => toast.error(t("genericError")),
  });

  const remove = useMutation({
    mutationFn: deleteRoomWithFiles,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["rooms"] });
      setDeleting(null);
      toast.success(t("roomDeleted"));
    },
    onError: () => toast.error(t("genericError")),
  });

  function submitCreate(event: FormEvent) {
    event.preventDefault();
    const trimmed = name.trim();
    if (trimmed) create.mutate(trimmed);
  }

  function submitRename(event: FormEvent) {
    event.preventDefault();
    const trimmed = renameValue.trim();
    if (renaming && trimmed) rename.mutate({ id: renaming.id, name: trimmed });
  }

  return (
    <div className="min-h-screen bg-background">
      <AppHeader signedIn />
      <main className="mx-auto max-w-5xl px-4 py-8">
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
          <h1 className="truncate text-2xl font-bold text-foreground">{t("myRooms")}</h1>
          <Button type="button" onClick={() => setCreateOpen(true)}>
            <Plus className="size-4" />
            {t("newRoom")}
          </Button>
        </div>

        {rooms.length === 0 ? (
          <p className="mt-10 rounded-xl border border-dashed bg-card p-10 text-center text-muted-foreground">
            {t("noRooms")}
          </p>
        ) : (
          <ul className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {rooms.map((room) => {
              const isOwner = room.owner_id === user.id;
              return (
                <li key={room.id} className="flex flex-col rounded-xl border bg-card p-4 shadow-soft">
                  <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2">
                    <h2 className="truncate text-base font-semibold text-foreground" dir="auto">
                      {room.name}
                    </h2>
                    <span className="shrink-0 rounded-full bg-accent px-2 py-0.5 text-xs text-accent-foreground">
                      {isOwner ? t("owner") : t("participant")}
                    </span>
                  </div>
                  <div className="mt-4 flex flex-wrap items-center gap-1">
                    <Button asChild size="sm">
                      <Link to="/room/$roomId" params={{ roomId: room.id }}>
                        {t("open")}
                      </Link>
                    </Button>
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      aria-label={t("copyInvite")}
                      title={t("copyInvite")}
                      onClick={() => void copyInviteLink(room.invite_token, t("inviteCopied"), t("copyFailed"))}
                    >
                      <Link2 className="size-4" />
                    </Button>
                    {isOwner ? (
                      <>
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          aria-label={t("rename")}
                          title={t("rename")}
                          onClick={() => {
                            setRenaming(room);
                            setRenameValue(room.name);
                          }}
                        >
                          <Pencil className="size-4" />
                        </Button>
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          aria-label={t("delete")}
                          title={t("delete")}
                          onClick={() => setDeleting(room)}
                        >
                          <Trash2 className="size-4 text-destructive" />
                        </Button>
                      </>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </main>

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent>
          <form onSubmit={submitCreate} className="space-y-4">
            <DialogHeader>
              <DialogTitle>{t("newRoom")}</DialogTitle>
            </DialogHeader>
            <div className="space-y-1.5">
              <Label htmlFor="room-name">{t("roomName")}</Label>
              <Input id="room-name" value={name} onChange={(e) => setName(e.target.value)} placeholder={t("roomNamePlaceholder")} maxLength={120} required autoFocus />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>{t("cancel")}</Button>
              <Button type="submit" disabled={create.isPending}>{t("create")}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={renaming !== null} onOpenChange={(open) => !open && setRenaming(null)}>
        <DialogContent>
          <form onSubmit={submitRename} className="space-y-4">
            <DialogHeader>
              <DialogTitle>{t("rename")}</DialogTitle>
            </DialogHeader>
            <div className="space-y-1.5">
              <Label htmlFor="room-rename">{t("roomName")}</Label>
              <Input id="room-rename" value={renameValue} onChange={(e) => setRenameValue(e.target.value)} maxLength={120} required autoFocus />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setRenaming(null)}>{t("cancel")}</Button>
              <Button type="submit" disabled={rename.isPending}>{t("save")}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <AlertDialog open={deleting !== null} onOpenChange={(open) => !open && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("deleteRoomTitle")}</AlertDialogTitle>
            <AlertDialogDescription>{t("deleteRoomBody", { name: deleting?.name ?? "" })}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("cancel")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                if (deleting) remove.mutate(deleting.id);
              }}
            >
              {t("delete")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
