import { useI18n } from "@/lib/i18n";

export function BrandMark({ className = "size-8" }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden="true">
      <rect width="64" height="64" rx="14" className="fill-primary" />
      <path
        d="M14 44c8-2 10-18 18-18s6 14 18 10"
        fill="none"
        strokeWidth="5"
        strokeLinecap="round"
        className="stroke-primary-foreground"
      />
      <circle cx="46" cy="20" r="5" className="fill-highlight" />
    </svg>
  );
}

export function Brand() {
  const { t } = useI18n();
  return (
    <span className="inline-flex items-center gap-2">
      <BrandMark />
      <span className="text-lg font-bold tracking-tight text-foreground">{t("brand")}</span>
    </span>
  );
}
