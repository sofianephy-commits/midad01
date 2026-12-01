import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { AppHeader } from "@/components/AppHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { useI18n } from "@/lib/i18n";

export const Route = createFileRoute("/reset-password")({
  head: () => ({
    meta: [
      { title: "استعادة كلمة المرور — مِداد" },
      { name: "description", content: "عيّن كلمة مرور جديدة لحسابك في مِداد." },
      { property: "og:title", content: "استعادة كلمة المرور — مِداد" },
      { property: "og:description", content: "عيّن كلمة مرور جديدة لحسابك في مِداد." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: ResetPasswordPage,
});

function ResetPasswordPage() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    // The recovery link signs the visitor in; without that session the update is refused.
    const { error: err } = await supabase.auth.updateUser({ password });
    setBusy(false);
    if (err) {
      setError(t("resetInvalid"));
      return;
    }
    toast.success(t("passwordUpdated"));
    await navigate({ to: "/rooms", replace: true });
  }

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <AppHeader />
      <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center px-4 py-10">
        <form onSubmit={(e) => void onSubmit(e)} className="space-y-4 rounded-xl border bg-card p-6 shadow-soft">
          <h1 className="text-xl font-bold text-foreground">{t("setNewPassword")}</h1>
          <div className="space-y-1.5">
            <Label htmlFor="new-password">{t("newPassword")}</Label>
            <Input id="new-password" type="password" dir="ltr" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={8} autoComplete="new-password" />
            <p className="text-xs text-muted-foreground">{t("passwordHint")}</p>
          </div>
          {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
          <Button type="submit" className="w-full" disabled={busy}>{t("savePassword")}</Button>
        </form>
      </main>
    </div>
  );
}
