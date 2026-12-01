import { useState, type FormEvent } from "react";
import { ChevronDown, Plus } from "lucide-react";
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useI18n } from "@/lib/i18n";
import type { RoomPage } from "@/lib/rooms";
import { cn } from "@/lib/utils";

type Props = {
  pages: RoomPage[];
  currentId: string | null;
  canEdit: boolean;
  onSelect: (id: string) => void;
  onAdd: () => void;
  onRename: (page: RoomPage, name: string) => void;
  onDuplicate: (page: RoomPage) => void;
  onMove: (page: RoomPage, direction: -1 | 1) => void;
  onDelete: (page: RoomPage) => void;
};

export function PagesBar({ pages, currentId, canEdit, onSelect, onAdd, onRename, onDuplicate, onMove, onDelete }: Props) {
  const { t } = useI18n();
  const [renaming, setRenaming] = useState<RoomPage | null>(null);
  const [value, setValue] = useState("");
  const [deleting, setDeleting] = useState<RoomPage | null>(null);

  function submitRename(event: FormEvent) {
    event.preventDefault();
    const trimmed = value.trim();
    if (renaming && trimmed) onRename(renaming, trimmed);
    setRenaming(null);
  }

  return (
    <nav aria-label={t("page")} className="flex shrink-0 items-center gap-1 overflow-x-auto border-t bg-card px-2 py-1.5">
      {pages.map((page, i) => {
        const active = page.id === currentId;
        return (
          <div
            key={page.id}
            className={cn(
              "flex shrink-0 items-center rounded-md border text-sm",
              active ? "border-primary bg-accent text-accent-foreground" : "border-transparent text-muted-foreground hover:bg-muted",
            )}
          >
            <button
              type="button"
              aria-current={active ? "page" : undefined}
              onClick={() => onSelect(page.id)}
              className="max-w-40 truncate px-3 py-1.5 font-medium"
              dir="auto"
            >
              {page.name}
            </button>
            {canEdit ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    aria-label={t("pageOptions", { name: page.name })}
                    className="rounded-md px-1.5 py-1.5 hover:bg-background/60"
                  >
                    <ChevronDown className="size-3.5" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start">
                  <DropdownMenuItem onSelect={() => { setRenaming(page); setValue(page.name); }}>{t("rename")}</DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => onDuplicate(page)}>{t("duplicate")}</DropdownMenuItem>
                  <DropdownMenuItem disabled={i === 0} onSelect={() => onMove(page, -1)}>{t("moveEarlier")}</DropdownMenuItem>
                  <DropdownMenuItem disabled={i === pages.length - 1} onSelect={() => onMove(page, 1)}>{t("moveLater")}</DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem disabled={pages.length <= 1} className="text-destructive" onSelect={() => setDeleting(page)}>
                    {t("delete")}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            ) : null}
          </div>
        );
      })}
      {canEdit ? (
        <Button type="button" size="sm" variant="ghost" className="shrink-0" onClick={onAdd}>
          <Plus className="size-4" />
          {t("addPage")}
        </Button>
      ) : null}

      <Dialog open={renaming !== null} onOpenChange={(open) => !open && setRenaming(null)}>
        <DialogContent>
          <form onSubmit={submitRename} className="space-y-4">
            <DialogHeader>
              <DialogTitle>{t("rename")}</DialogTitle>
            </DialogHeader>
            <div className="space-y-1.5">
              <Label htmlFor="page-name">{t("pageName")}</Label>
              <Input id="page-name" value={value} onChange={(e) => setValue(e.target.value)} maxLength={80} required autoFocus />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setRenaming(null)}>{t("cancel")}</Button>
              <Button type="submit">{t("save")}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <AlertDialog open={deleting !== null} onOpenChange={(open) => !open && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("deletePageTitle")}</AlertDialogTitle>
            <AlertDialogDescription>{t("deletePageBody", { name: deleting?.name ?? "" })}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("cancel")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (deleting) onDelete(deleting);
                setDeleting(null);
              }}
            >
              {t("delete")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </nav>
  );
}
