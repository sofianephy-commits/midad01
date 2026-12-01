import { createFileRoute, Link, useRouter } from "@tanstack/react-router";
import { useEffect } from "react";
import { AppHeader } from "@/components/AppHeader";
import { BrandMark } from "@/components/Brand";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { safeNextPath } from "@/lib/board-sync";
import { useI18n } from "@/lib/i18n";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "مِداد — سبورة تعليمية تفاعلية" },
      {
        name: "description",
        content: "أنشئ غرفة، ادعُ طلابك برابط، واشرح على سبورة متعددة الصفحات تُحفظ تلقائيًا.",
      },
      { property: "og:title", content: "مِداد — سبورة تعليمية تفاعلية" },
      {
        property: "og:description",
        content: "أنشئ غرفة، ادعُ طلابك برابط، واشرح على سبورة متعددة الصفحات تُحفظ تلقائيًا.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Index,
});

function Index() {
  const { t } = useI18n();
  const router = useRouter();

  // Signed-in visitors (including those returning from Google/Lovable sign-in) go straight to the app.
  useEffect(() => {
    let cancelled = false;
    void supabase.auth.getSession().then(({ data }) => {
      if (cancelled || !data.session) return;
      const next = safeNextPath(window.sessionStorage.getItem("midad-next"));
      window.sessionStorage.removeItem("midad-next");
      router.history.replace(next);
    });
    return () => {
      cancelled = true;
    };
  }, [router]);

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <AppHeader />
      <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col items-center justify-center px-6 py-16 text-center">
        <BrandMark className="size-16" />
        <h1 className="mt-6 text-3xl font-bold tracking-tight text-foreground sm:text-4xl">
          {t("tagline")}
        </h1>
        <p className="mt-4 text-base leading-relaxed text-muted-foreground">{t("introBody")}</p>
        <Button asChild size="lg" className="mt-8">
          <Link to="/rooms">{t("start")}</Link>
        </Button>
      </main>
    </div>
  );
}
