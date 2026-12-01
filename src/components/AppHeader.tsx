import { Link, useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { Languages, LogOut } from "lucide-react";
import { Brand } from "@/components/Brand";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { useI18n } from "@/lib/i18n";

export function LanguageToggle() {
  const { t, toggle } = useI18n();
  return (
    <Button type="button" variant="ghost" size="sm" onClick={toggle}>
      <Languages className="size-4" />
      <span>{t("language")}</span>
    </Button>
  );
}

export function useSignOut() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  return async () => {
    await queryClient.cancelQueries();
    queryClient.clear();
    await supabase.auth.signOut();
    await navigate({ to: "/auth", replace: true });
  };
}

export function AppHeader({ signedIn = false }: { signedIn?: boolean }) {
  const { t } = useI18n();
  const signOut = useSignOut();
  return (
    <header className="border-b bg-card">
      <div className="mx-auto grid max-w-5xl grid-cols-[minmax(0,1fr)_auto] items-center gap-2 px-4 py-3">
        <Link to="/" className="min-w-0">
          <Brand />
        </Link>
        <div className="flex shrink-0 items-center gap-1">
          <LanguageToggle />
          {signedIn ? (
            <Button type="button" variant="outline" size="sm" onClick={() => void signOut()}>
              <LogOut className="size-4" />
              <span className="hidden sm:inline">{t("signOut")}</span>
              <span className="sr-only sm:hidden">{t("signOut")}</span>
            </Button>
          ) : null}
        </div>
      </div>
    </header>
  );
}
