"use client";

import { useTranslations } from "next-intl";
import { useId, type ReactNode } from "react";
import { Link } from "@/i18n/navigation";

const DocumentLink = ({ href, children }: { href: "/terms" | "/privacy"; children: ReactNode }) => (
  <Link href={href} target="_blank" className="font-semibold text-foreground underline decoration-border-strong underline-offset-4 hover:decoration-foreground">
    {children}
  </Link>
);

/** The box that is ticked to accept the terms and the privacy policy. Never ticked in advance. */
export function LegalConsent({ checked, onChange, error }: { checked: boolean; onChange: (checked: boolean) => void; error?: string | null }) {
  const t = useTranslations("legal");
  const id = useId();
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-start gap-3">
        <input
          id={id}
          type="checkbox"
          name="legal"
          checked={checked}
          onChange={(event) => onChange(event.target.checked)}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          required
          className="mt-1 size-5 shrink-0 accent-foreground"
        />
        <label htmlFor={id} className="text-small text-secondary">
          {t.rich("consent", {
            terms: (text) => <DocumentLink href="/terms">{text}</DocumentLink>,
            privacy: (text) => <DocumentLink href="/privacy">{text}</DocumentLink>,
          })}
        </label>
      </div>
      {error && (
        <p id={`${id}-error`} className="text-small font-medium text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
