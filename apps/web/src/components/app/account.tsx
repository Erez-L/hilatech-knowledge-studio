"use client";

import { Trash2 } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { ApiError, forgetStoredWorkspace, type AccountView } from "@/lib/api";
import { VerifyArt } from "@/components/shared/illustrations";
import { PageBanner } from "@/components/shared/tones";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { PasswordField } from "@/components/ui/password-field";
import { useApp } from "./app-provider";
import { OpenNavigationButton } from "./app-shell";

/**
 * The person's own account, and deleting it. What will be deleted is written out for this
 * account before the password is asked for, and one more question comes before it happens.
 */
export function Account() {
  const t = useTranslations("app.account");
  const locale = useLocale();
  const { api, handleAuthError } = useApp();
  const passwordRef = useRef<HTMLInputElement>(null);

  const [account, setAccount] = useState<AccountView | null>(null);
  const [failed, setFailed] = useState(false);
  const [password, setPassword] = useState("");
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(
    async (signal?: AbortSignal) => {
      try {
        setAccount(await api.account(signal));
        setFailed(false);
      } catch (cause) {
        if (signal?.aborted || handleAuthError(cause)) return;
        setFailed(true);
      }
    },
    [api, handleAuthError],
  );

  useEffect(() => {
    const controller = new AbortController();
    // Initial load: state is set after the request resolves.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const by = (outcome: AccountView["organizations"][number]["outcome"]) => account?.organizations.filter((o) => o.outcome === outcome) ?? [];
  const blocked = by("blocked");
  const deleted = by("delete");

  const ask = (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    if (!password) {
      setPasswordError(t("errors.required"));
      passwordRef.current?.focus();
      return;
    }
    setPasswordError(null);
    setConfirming(true);
  };

  const remove = async () => {
    setBusy(true);
    try {
      await api.deleteAccount(password, deleted.map((organization) => organization.id));
      forgetStoredWorkspace();
      // A full load: nothing of the deleted account stays in the page.
      window.location.replace(`/${locale}/sign-in?account=deleted`);
      return; // the dialog stays busy until the browser leaves
    } catch (cause) {
      setBusy(false);
      setConfirming(false);
      if (handleAuthError(cause)) return;
      const code = cause instanceof ApiError ? cause.code : "internal";
      if (code === "forbidden") {
        setPasswordError(t("errors.password"));
        return;
      }
      // Someone joined or left in the meantime: show what is true now.
      if (code === "conflict") await load();
      setError(t.has(`errors.${code}`) ? t(`errors.${code}`) : t("errors.internal"));
    }
  };

  return (
    <main className="relative flex min-w-0 flex-1 flex-col">
      <header className="flex h-16 shrink-0 items-center gap-2 border-b border-border px-3 sm:px-5">
        <OpenNavigationButton />
        <p className="text-[0.9375rem] font-bold">{t("title")}</p>
      </header>

      <div className="scroll-quiet min-h-0 flex-1 overflow-y-auto">
        <div className="app-rise mx-auto w-full max-w-[52rem] px-4 py-8 sm:px-8 sm:py-10">
          <PageBanner tone="sun" title={t("title")} body={account ? t("signedInAs", { email: account.email }) : null} art={<VerifyArt />} />

          <section aria-labelledby="delete-title" className="mt-8 rounded-panel border border-danger/40 bg-surface p-5">
            <h2 id="delete-title" className="type-h3">
              {t("deleteTitle")}
            </h2>
            {failed ? (
              <p role="alert" className="mt-3 text-small text-danger">
                {t("errors.load")}
              </p>
            ) : account === null ? (
              <div className="mt-3 flex flex-col gap-2" aria-hidden>
                <span className="skeleton h-4 w-4/5" />
                <span className="skeleton h-4 w-3/5" />
              </div>
            ) : (
              <>
                <p className="mt-2 text-secondary">{t("deleteBody")}</p>
                <ul className="mt-4 flex list-disc flex-col gap-2 ps-5 text-secondary [overflow-wrap:anywhere]">
                  <li>{t("effects.account")}</li>
                  <li>{t("effects.conversations")}</li>
                  {account.organizations.map((organization) => (
                    <li key={organization.id} className={organization.outcome === "blocked" ? "font-semibold text-danger" : undefined}>
                      {t(`effects.${organization.outcome}`, { organization: organization.name, count: organization.documentCount })}
                    </li>
                  ))}
                </ul>
                <p className="mt-4 text-small text-tertiary">{t("remains")}</p>

                <p role="alert" className="mt-4 rounded-control border border-danger/40 bg-danger-surface px-4 py-3 text-small font-medium text-danger empty:hidden">
                  {error}
                </p>

                {blocked.length > 0 ? (
                  <p className="mt-5 rounded-control border border-border-strong bg-sunken px-4 py-3 text-small font-medium">{t("blockedHelp")}</p>
                ) : (
                  <form noValidate onSubmit={ask} className="mt-5 flex max-w-[26rem] flex-col gap-4">
                    <PasswordField
                      ref={passwordRef}
                      id="delete-account-password"
                      name="password"
                      label={t("password")}
                      autoComplete="current-password"
                      maxLength={128}
                      required
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                      error={passwordError}
                    />
                    <Button type="submit" variant="danger" size="lg" disabled={busy} className="self-start">
                      <Trash2 aria-hidden />
                      {t("delete")}
                    </Button>
                  </form>
                )}
              </>
            )}
          </section>
        </div>
      </div>

      <ConfirmDialog
        open={confirming}
        title={t("confirmTitle")}
        body={t("confirmBody", { count: deleted.reduce((sum, organization) => sum + organization.documentCount, 0) })}
        confirmLabel={t("confirm")}
        cancelLabel={t("cancel")}
        busyLabel={t("deleting")}
        busy={busy}
        danger
        onConfirm={() => void remove()}
        onCancel={() => setConfirming(false)}
      />
    </main>
  );
}
