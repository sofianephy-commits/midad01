import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { AppHeader } from "@/components/AppHeader";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { useI18n, type TranslationKey } from "@/lib/i18n";

export const Route = createFileRoute("/_authenticated/join/$token")({
  head: () => ({
    meta: [
      { title: "الانضمام إلى غرفة — مِداد" },
      { name: "description", content: "انضم إلى غرفة سبورة عبر رابط الدعوة." },
      { property: "og:title", content: "الانضمام إلى غرفة — مِداد" },
      { property: "og:description", content: "انضم إلى غرفة سبورة عبر رابط الدعوة." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: JoinPage,
});

type JoinResult = { roomId: string } | { failure: TranslationKey };

function JoinPage() {
  const { t } = useI18n();
  const { token } = Route.useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const join = useQuery({
    queryKey: ["join", token],
    retry: false,
    staleTime: Infinity,
    queryFn: async (): Promise<JoinResult> => {
      const { data, error } = await supabase.rpc("join_room", { _token: token });
      if (!error && data) return { roomId: data };
      const message = error?.message ?? "";
      if (message.includes("room_locked")) return { failure: "roomLocked" };
      if (message.includes("banned")) return { failure: "banned" };
      if (message.includes("invite_not_found")) return { failure: "inviteNotFound" };
      throw error ?? new Error("join failed");
    },
  });

  const roomId = join.data && "roomId" in join.data ? join.data.roomId : null;
  useEffect(() => {
    if (!roomId) return;
    void queryClient.invalidateQueries({ queryKey: ["rooms"] });
    void navigate({ to: "/room/$roomId", params: { roomId }, replace: true });
  }, [roomId, navigate, queryClient]);

  const failure = join.data && "failure" in join.data ? t(join.data.failure) : join.isError ? t("genericError") : null;

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <AppHeader signedIn />
      <main className="flex flex-1 flex-col items-center justify-center gap-4 p-6 text-center">
        {failure ? (
          <>
            <p role="alert" className="text-base text-foreground">{failure}</p>
            <Button asChild variant="outline">
              <Link to="/rooms">{t("backToRooms")}</Link>
            </Button>
          </>
        ) : (
          <p role="status" className="text-sm text-muted-foreground">{t("joining")}</p>
        )}
      </main>
    </div>
  );
}
