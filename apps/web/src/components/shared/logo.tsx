import { useTranslations } from "next-intl";
import { cn } from "@/lib/cn";

/**
 * Brand mark: HilaTech's "h", the same drawing on all HilaTech sites, in this product's
 * colours. Never mirrored in RTL (it is a brand graphic).
 */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" fill="none" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" className={cn("size-7 shrink-0", className)} aria-hidden>
      <rect width="32" height="32" rx="8" fill="var(--logo-page)" />
      <path d="M10 24V8.5M10 16.5c1.6-2 3.6-3 5.6-3 3 0 5.4 2 5.4 5.4V24" stroke="#ffffff" />
      <path d="M17 8.5h2.5M22 8.5h1.5" stroke="var(--lime-400)" />
    </svg>
  );
}

export function Logo({
  className,
  compact,
  tone = "default",
}: {
  className?: string;
  compact?: boolean;
  tone?: "default" | "stage";
}) {
  const t = useTranslations("common");
  return (
    <span
      dir="ltr"
      className={cn("inline-flex items-center gap-2.5", tone === "stage" && "[--logo-page:#2f4a44]", className)}
    >
      <LogoMark />
      <span className="flex flex-col leading-none">
        <span className="text-[0.9375rem] font-extrabold tracking-[-0.02em]">{t("brandPrimary")}</span>
        {!compact && (
          <span
            className={cn(
              "mt-1 text-[0.75rem] font-medium tracking-[0.01em]",
              tone === "stage" ? "text-on-stage-muted" : "text-secondary",
            )}
          >
            {t("brandSecondary")}
          </span>
        )}
      </span>
    </span>
  );
}
