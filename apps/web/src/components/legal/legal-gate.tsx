"use client";

import { LoaderCircle } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState, type FormEvent, type ReactNode } from "react";
import { Logo } from "@/components/shared/logo";
import { Button } from "@/components/ui/button";
import { Link, usePathname, useRouter } from "@/i18n/navigation";
import { authClient } from "@/lib/auth-client";
import { OPEN_BEFORE_TERMS } from "@/lib/legal";
import { LegalConsent } from "./legal-consent";

/**
 * Stands before the application while `version` waits for the person's acceptance: an account from before the
 * terms, or a new version of them. The account and team screens stay open, so nobody has to
 * accept in order to leave.
 * The API refuses the rest on its own (server/context.ts).
 */
export function LegalGate({ version, children }: { version: string | null; children: ReactNode }) {
  const t = useTranslations("legal");
  const locale = useLocale();
  const router = useRouter();
  const pathname = usePathname();
  const [checked, setChecked] = useState(false);
  const [missing, setMissing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (version === null || OPEN_BEFORE_TERMS.includes(pathname)) return children;

  async function accept(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!checked) {
      setMissing(true);
      return event.currentTarget.querySelector<HTMLElement>('[name="legal"]')?.focus();
    }
    setBusy(true);
    setError(null);
    const response = await fetch("/api/v1/account/legal-acceptance", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ legalVersion: version, locale }),
    }).catch(() => null);
    // A full load: everything the application asked for before was refused.
    if (response?.ok) return window.location.reload();
    setBusy(false);
    if (response?.status === 401) return router.replace("/sign-in");
    setError(response?.status === 403 ? t("changed") : t("failed"));
  }

  return (
    <main className="flex min-h-dvh items-center justify-center px-(--gutter) py-10">
      <form onSubmit={(event) => void accept(event)} noValidate className="flex w-full max-w-[30rem] flex-col gap-6 rounded-panel border border-border bg-surface p-6 sm:p-8">
        <Logo />
        <div>
          <h1 className="text-app-title leading-(--leading-heading) font-extrabold tracking-(--tracking-heading)">{t("gateTitle")}</h1>
          <p className="mt-3 text-secondary">{t("gateBody")}</p>
        </div>
        {error && (
          <p role="alert" className="rounded-control border border-danger/40 bg-danger-surface px-4 py-3 text-small font-medium text-danger">
            {error}
          </p>
        )}
        <LegalConsent
          checked={checked}
          onChange={(value) => {
            setChecked(value);
            setMissing(false);
          }}
          error={missing ? t("required") : null}
        />
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" size="lg" disabled={busy}>
            {busy && <LoaderCircle className="animate-spin" aria-hidden />}
            {t("accept")}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="lg"
            onClick={async () => {
              await authClient.signOut();
              router.replace("/sign-in");
            }}
          >
            {t("signOut")}
          </Button>
        </div>
        <Link href="/app/account" className="self-start text-small text-secondary underline underline-offset-4 hover:text-foreground">
          {t("deleteAccount")}
        </Link>
      </form>
    </main>
  );
}
