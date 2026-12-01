import { createFileRoute, useRouter } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import { LovableMark } from "@lovable.dev/cloud-auth-js/react";
import { toast } from "sonner";
import { AppHeader } from "@/components/AppHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { lovable } from "@/integrations/lovable";
import { supabase } from "@/integrations/supabase/client";
import { safeNextPath } from "@/lib/board-sync";
import { useI18n } from "@/lib/i18n";

export const Route = createFileRoute("/auth")({
  validateSearch: (search: Record<string, unknown>): { redirect?: string } => {
    const value = search["redirect"];
    return typeof value === "string" ? { redirect: safeNextPath(value) } : {};
  },
  head: () => ({
    meta: [
      { title: "تسجيل الدخول — مِداد" },
      { name: "description", content: "سجّل الدخول أو أنشئ حسابًا لاستخدام سبورة مِداد التعليمية." },
      { property: "og:title", content: "تسجيل الدخول — مِداد" },
      { property: "og:description", content: "سجّل الدخول أو أنشئ حسابًا لاستخدام سبورة مِداد التعليمية." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: AuthPage,
});

type Mode = "signin" | "signup" | "forgot";

function GoogleLogo() {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
      <path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z" />
      <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z" />
      <path fill="#FBBC05" d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z" />
      <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z" />
    </svg>
  );
}

function AuthPage() {
  const { t } = useI18n();
  const router = useRouter();
  const search = Route.useSearch();
  const next = safeNextPath(search.redirect);
  const [mode, setMode] = useState<Mode>("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void supabase.auth.getSession().then(({ data }) => {
      if (!cancelled && data.session) router.history.replace(next);
    });
    return () => {
      cancelled = true;
    };
  }, [router, next]);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      if (mode === "signin") {
        const { error: err } = await supabase.auth.signInWithPassword({ email, password });
        if (err) setError(t("signInFailed"));
        else router.history.replace(next);
      } else if (mode === "signup") {
        const { data, error: err } = await supabase.auth.signUp({
          email,
          password,
          options: {
            emailRedirectTo: window.location.origin,
            data: { display_name: name.trim() },
          },
        });
        if (err) setError(t("signUpFailed"));
        else if (data.session) router.history.replace(next);
        else {
          window.sessionStorage.setItem("midad-next", next);
          setNotice(t("checkEmail"));
        }
      } else {
        const { error: err } = await supabase.auth.resetPasswordForEmail(email, {
          redirectTo: `${window.location.origin}/reset-password`,
        });
        if (err) setError(t("genericError"));
        else setNotice(t("resetSent"));
      }
    } finally {
      setBusy(false);
    }
  }

  async function oauth(provider: "google" | "lovable") {
    setError(null);
    window.sessionStorage.setItem("midad-next", next);
    const result = await lovable.auth.signInWithOAuth(provider, {
      redirect_uri: window.location.origin,
    });
    if (result.error) {
      toast.error(t("genericError"));
      return;
    }
    if (result.redirected) return;
    window.sessionStorage.removeItem("midad-next");
    router.history.replace(next);
  }

  const title = mode === "signin" ? t("signIn") : mode === "signup" ? t("signUp") : t("forgotPassword");

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <AppHeader />
      <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center px-4 py-10">
        <div className="rounded-xl border bg-card p-6 shadow-soft">
          <h1 className="text-xl font-bold text-foreground">{title}</h1>

          <form onSubmit={(e) => void onSubmit(e)} className="mt-5 space-y-4">
            {mode === "signup" ? (
              <div className="space-y-1.5">
                <Label htmlFor="name">{t("displayName")}</Label>
                <Input id="name" value={name} onChange={(e) => setName(e.target.value)} required maxLength={80} autoComplete="name" />
              </div>
            ) : null}
            <div className="space-y-1.5">
              <Label htmlFor="email">{t("email")}</Label>
              <Input id="email" type="email" dir="ltr" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" />
            </div>
            {mode !== "forgot" ? (
              <div className="space-y-1.5">
                <Label htmlFor="password">{t("password")}</Label>
                <Input
                  id="password"
                  type="password"
                  dir="ltr"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  minLength={8}
                  autoComplete={mode === "signup" ? "new-password" : "current-password"}
                />
                {mode === "signup" ? <p className="text-xs text-muted-foreground">{t("passwordHint")}</p> : null}
              </div>
            ) : null}

            {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
            {notice ? <p role="status" className="rounded-md bg-accent px-3 py-2 text-sm text-accent-foreground">{notice}</p> : null}

            <Button type="submit" className="w-full" disabled={busy}>
              {mode === "signin" ? t("signIn") : mode === "signup" ? t("signUp") : t("sendResetLink")}
            </Button>
          </form>

          {mode === "signin" ? (
            <button type="button" className="mt-3 text-sm text-primary underline-offset-4 hover:underline" onClick={() => { setMode("forgot"); setError(null); setNotice(null); }}>
              {t("forgotPassword")}
            </button>
          ) : null}

          {mode !== "forgot" ? (
            <>
              <div className="my-5 flex items-center gap-3 text-xs text-muted-foreground">
                <span className="h-px flex-1 bg-border" />
                {t("or")}
                <span className="h-px flex-1 bg-border" />
              </div>
              <div className="space-y-2">
                <Button
                  type="button"
                  variant="outline"
                  className="w-full gap-2.5 font-medium"
                  style={{ backgroundColor: "#FFFFFF", borderColor: "#747775", color: "#1F1F1F" }}
                  onClick={() => void oauth("google")}
                >
                  <GoogleLogo />
                  {t("continueGoogle")}
                </Button>
                <Button type="button" variant="outline" className="w-full gap-2.5 font-medium" onClick={() => void oauth("lovable")}>
                  <LovableMark className="size-[18px]" />
                  {t("continueLovable")}
                </Button>
              </div>
            </>
          ) : null}

          <p className="mt-5 text-sm text-muted-foreground">
            {mode === "signin" ? t("noAccount") : mode === "signup" ? t("haveAccount") : ""}{" "}
            <button
              type="button"
              className="font-medium text-primary underline-offset-4 hover:underline"
              onClick={() => { setMode(mode === "signin" ? "signup" : "signin"); setError(null); setNotice(null); }}
            >
              {mode === "signin" ? t("signUp") : mode === "signup" ? t("signIn") : t("backToSignIn")}
            </button>
          </p>
        </div>
      </main>
    </div>
  );
}
