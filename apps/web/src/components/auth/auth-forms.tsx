"use client";

import { LoaderCircle, MailCheck } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Link, useRouter } from "@/i18n/navigation";
import { storeOrganizationId } from "@/lib/api";
import { authClient } from "@/lib/auth-client";
import { LegalConsent } from "@/components/legal/legal-consent";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { PasswordField } from "@/components/ui/password-field";

type FieldName = "name" | "email" | "password";
type Errors = Partial<Record<FieldName, string>>;
type AuthError = { status?: number; code?: string } | null | undefined;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function useAuthMessages() {
  const t = useTranslations("auth.errors");
  const tl = useTranslations("legal");
  const validate = (values: Partial<Record<FieldName, string>>, fields: FieldName[]): Errors => {
    const errors: Errors = {};
    for (const field of fields) {
      const value = (values[field] ?? "").trim();
      if (!value) errors[field] = t("required");
      else if (field === "email" && !EMAIL.test(value)) errors[field] = t("email");
      else if (field === "password" && fields.includes("name") && value.length < 10) errors[field] = t("passwordShort");
      else if (field === "password" && value.length > 128) errors[field] = t("passwordLong");
    }
    return errors;
  };
  const describe = (error: AuthError): string => {
    if (error?.status === 429) return t("rateLimited");
    if (error?.status === 503) return t("notConfigured");
    switch (error?.code) {
      case "legal_acceptance_required":
        return tl("changed");
      case "INVALID_EMAIL_OR_PASSWORD":
      case "INVALID_PASSWORD":
      case "USER_NOT_FOUND":
        return t("invalidCredentials");
      case "EMAIL_NOT_VERIFIED":
        return t("notVerified");
      case "PASSWORD_TOO_SHORT":
        return t("passwordShort");
      case "PASSWORD_TOO_LONG":
        return t("passwordLong");
      case "INVALID_EMAIL":
        return t("email");
      case "EMAIL_PASSWORD_SIGN_UP_DISABLED":
      case "SIGN_UP_DISABLED":
        return t("signupDisabled");
      default:
        return t("generic");
    }
  };
  return { validate, describe };
}

/** POSTs JSON to one of our own endpoints. Returns null on success, or the status and code of the failure. */
async function postJson(path: string, body: object): Promise<AuthError> {
  try {
    const response = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    if (response.ok) return null;
    const payload = (await response.json().catch(() => null)) as { error?: { code?: string } } | null;
    const code = payload?.error?.code;
    return { status: response.status, code: code === "forbidden" ? "SIGN_UP_DISABLED" : code };
  } catch {
    return { status: 0 };
  }
}

function focusFirst(form: HTMLFormElement | null, errors: Errors) {
  const first = (["name", "email", "password"] as const).find((field) => errors[field]);
  if (first) form?.querySelector<HTMLElement>(`[name="${first}"]`)?.focus();
}

/** The state of the "I accept" box in a form that opens an account. Nothing to tick while there is no version. */
function useConsent(version: string | null) {
  const t = useTranslations("legal");
  const [checked, setChecked] = useState(false);
  const [missing, setMissing] = useState(false);
  return {
    /** True when the form may go on; otherwise the box says what is missing. */
    given: () => {
      const ok = version === null || checked;
      setMissing(!ok);
      return ok;
    },
    field: version !== null && (
      <LegalConsent
        checked={checked}
        onChange={(value) => {
          setChecked(value);
          setMissing(false);
        }}
        error={missing ? t("required") : null}
      />
    ),
    values: version === null ? {} : { legalVersion: version },
  };
}

function FormShell({ title, body, children, footer }: { title: string; body: string; children: ReactNode; footer?: ReactNode }) {
  return (
    <div>
      <h1 className="text-app-title leading-(--leading-heading) font-extrabold tracking-(--tracking-heading)">{title}</h1>
      <p className="mt-3 text-secondary">{body}</p>
      <div className="mt-8">{children}</div>
      {footer && <p className="mt-8 border-t border-border pt-6 text-small text-secondary">{footer}</p>}
    </div>
  );
}

function SubmitButton({ pending, label, pendingLabel }: { pending: boolean; label: string; pendingLabel: string }) {
  return (
    <Button type="submit" size="lg" disabled={pending} className="w-full disabled:opacity-80">
      {pending && <LoaderCircle className="animate-spin" aria-hidden />}
      {pending ? pendingLabel : label}
    </Button>
  );
}

const FormAlert = ({ children }: { children: ReactNode }) => (
  <p role="alert" className="rounded-control border border-danger/40 bg-danger-surface px-4 py-3 text-small font-medium text-danger empty:hidden">
    {children}
  </p>
);

function Notice({ title, body, children }: { title: string; body: string; children?: ReactNode }) {
  return (
    <div role="status">
      <span className="inline-flex size-12 items-center justify-center rounded-full bg-highlight text-foreground">
        <MailCheck className="size-6" aria-hidden />
      </span>
      <h1 className="mt-6 text-app-title leading-(--leading-heading) font-extrabold tracking-(--tracking-heading)">{title}</h1>
      <p className="mt-3 text-secondary [overflow-wrap:anywhere]">{body}</p>
      {children && <div className="mt-8 flex flex-wrap items-center gap-4">{children}</div>}
    </div>
  );
}

const linkClass = "font-semibold text-foreground underline decoration-border-strong underline-offset-4 hover:decoration-foreground";

/**
 * The invitation a person was reading when they were sent to sign in. Kept for the browser tab
 * only, so that signing in leads back to the invitation.
 */
const pendingInvitation = {
  key: "hks-invitation",
  put(token: string) {
    try {
      window.sessionStorage.setItem(this.key, token);
    } catch {
      /* storage unavailable: the person opens the link again after signing in */
    }
  },
  take(): string | null {
    try {
      const token = window.sessionStorage.getItem(this.key);
      window.sessionStorage.removeItem(this.key);
      return token;
    } catch {
      return null;
    }
  },
};

/* ------------------------------------------------------------------ sign in */

export function SignInForm({ accountDeleted = false }: { accountDeleted?: boolean }) {
  const t = useTranslations("auth");
  const locale = useLocale();
  const router = useRouter();
  const { validate, describe } = useAuthMessages();
  const formRef = useRef<HTMLFormElement>(null);
  const [errors, setErrors] = useState<Errors>({});
  const [alert, setAlert] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget)) as Record<FieldName, string>;
    const found = validate(values, ["email", "password"]);
    setErrors(found);
    setAlert(null);
    if (Object.keys(found).length) return focusFirst(formRef.current, found);
    setPending(true);
    // Came here from an invitation: go back to it once signed in.
    const invitation = pendingInvitation.take();
    const { error } = await authClient.signIn.email({
      email: values.email.trim(),
      password: values.password,
      // Where the auth client sends the browser after signing in (and the verification link, if the address is not yet confirmed).
      callbackURL: invitation ? `/${locale}/invite?token=${encodeURIComponent(invitation)}` : `/${locale}/app`,
    });
    if (error) {
      if (invitation) pendingInvitation.put(invitation);
      setAlert(describe(error));
      setPending(false);
      return;
    }
    router.replace(invitation ? { pathname: "/invite", query: { token: invitation } } : "/app");
    router.refresh();
  }

  return (
    <FormShell
      title={t("signInTitle")}
      body={t("signInBody")}
      footer={
        <>
          {t("noAccount")}{" "}
          <Link href="/sign-up" className={linkClass}>
            {t("createAccount")}
          </Link>
        </>
      }
    >
      <form ref={formRef} onSubmit={onSubmit} noValidate className="flex flex-col gap-5">
        {accountDeleted && !alert && (
          <p role="status" className="rounded-control border border-border-strong bg-surface px-4 py-3 text-small font-medium">
            {t("accountDeleted")}
          </p>
        )}
        <FormAlert>{alert}</FormAlert>
        <Field id="sign-in-email" name="email" type="email" label={t("email")} autoComplete="username" ltr error={errors.email} required />
        <PasswordField
          id="sign-in-password"
          name="password"
          label={t("password")}
          autoComplete="current-password"
          error={errors.password}
          required
          trailing={
            <Link href="/forgot-password" className="text-label font-semibold text-secondary underline-offset-4 hover:text-foreground hover:underline">
              {t("forgot")}
            </Link>
          }
        />
        <SubmitButton pending={pending} label={t("signIn")} pendingLabel={t("signingIn")} />
      </form>
    </FormShell>
  );
}

/* ------------------------------------------------------------------ sign up */

/** Shown instead of the form while new accounts are not open. */
export function SignUpClosed() {
  const t = useTranslations("auth");
  return (
    <FormShell
      title={t("signUpClosedTitle")}
      body={t("signUpClosedBody")}
      footer={
        <>
          {t("haveAccount")}{" "}
          <Link href="/sign-in" className={linkClass}>
            {t("signIn")}
          </Link>
        </>
      }
    >
      <Button asChild size="lg" variant="outline" className="w-full">
        <Link href="/demo">{t("signUpClosedDemo")}</Link>
      </Button>
    </FormShell>
  );
}

/** The page the confirmation link opens. Pressing the button creates the account. */
export function VerifyEmail({ token }: { token: string | null }) {
  const t = useTranslations("auth");
  const { describe } = useAuthMessages();
  const [state, setState] = useState<"ready" | "working" | "done" | "invalid">(token ? "ready" : "invalid");
  const [alert, setAlert] = useState<string | null>(null);

  async function confirm() {
    setState("working");
    setAlert(null);
    const error = await postJson("/api/v1/auth/verify", { token });
    if (!error) return setState("done");
    if (error.status === 404 || error.status === 422) return setState("invalid");
    setAlert(describe(error));
    setState("ready");
  }

  if (state === "done") {
    return (
      <Notice title={t("verifiedTitle")} body={t("verifiedBody")}>
        <Button asChild>
          <Link href="/sign-in">{t("signIn")}</Link>
        </Button>
      </Notice>
    );
  }
  if (state === "invalid") {
    return (
      <Notice title={t("verifyInvalidTitle")} body={t("verifyInvalidBody")}>
        <Button asChild variant="outline">
          <Link href="/sign-up">{t("createAccount")}</Link>
        </Button>
      </Notice>
    );
  }
  return (
    <FormShell title={t("verifyTitle")} body={t("verifyBody")}>
      <div className="flex flex-col gap-5">
        <FormAlert>{alert}</FormAlert>
        <Button size="lg" className="w-full disabled:opacity-80" disabled={state === "working"} onClick={confirm}>
          {state === "working" && <LoaderCircle className="animate-spin" aria-hidden />}
          {state === "working" ? t("verifying") : t("verifyConfirm")}
        </Button>
      </div>
    </FormShell>
  );
}

export function SignUpForm({ legalVersion }: { legalVersion: string | null }) {
  const t = useTranslations("auth");
  const consent = useConsent(legalVersion);
  const locale = useLocale();
  const { validate, describe } = useAuthMessages();
  const formRef = useRef<HTMLFormElement>(null);
  const [errors, setErrors] = useState<Errors>({});
  const [alert, setAlert] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [resent, setResent] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget)) as Record<FieldName, string>;
    const found = validate(values, ["name", "email", "password"]);
    const agreed = consent.given();
    setErrors(found);
    setAlert(null);
    if (Object.keys(found).length) return focusFirst(formRef.current, found);
    if (!agreed) return formRef.current?.querySelector<HTMLElement>('[name="legal"]')?.focus();
    setPending(true);
    const email = values.email.trim();
    // Nothing is stored in the database yet: the account is created when the link in the email is confirmed.
    const error = await postJson("/api/v1/auth/register", { name: values.name.trim(), email, password: values.password, locale, ...consent.values });
    setPending(false);
    if (error) return setAlert(describe(error));
    setSentTo(email);
  }

  if (sentTo) {
    return (
      <Notice title={t("checkEmailTitle")} body={t("checkEmailBody", { email: sentTo })}>
        <Button
          variant="outline"
          onClick={async () => {
            const error = await postJson("/api/v1/auth/register/resend", { email: sentTo, locale });
            setResent(!error);
          }}
        >
          {t("resend")}
        </Button>
        <p aria-live="polite" className="text-small text-secondary">
          {resent ? t("resent") : null}
        </p>
      </Notice>
    );
  }

  return (
    <FormShell
      title={t("signUpTitle")}
      body={t("signUpBody")}
      footer={
        <>
          {t("haveAccount")}{" "}
          <Link href="/sign-in" className={linkClass}>
            {t("signIn")}
          </Link>
        </>
      }
    >
      <form ref={formRef} onSubmit={onSubmit} noValidate className="flex flex-col gap-5">
        <FormAlert>{alert}</FormAlert>
        <Field id="sign-up-name" name="name" label={t("name")} autoComplete="name" maxLength={120} error={errors.name} required />
        <Field id="sign-up-email" name="email" type="email" label={t("email")} autoComplete="username" ltr error={errors.email} required />
        <PasswordField
          id="sign-up-password"
          name="password"
          label={t("password")}
          autoComplete="new-password"
          hint={t("passwordHint")}
          error={errors.password}
          required
        />
        {consent.field}
        <SubmitButton pending={pending} label={t("signUp")} pendingLabel={t("signingUp")} />
      </form>
    </FormShell>
  );
}

/* ---------------------------------------------------------- forgot password */

export function ForgotPasswordForm() {
  const t = useTranslations("auth");
  const locale = useLocale();
  const { validate, describe } = useAuthMessages();
  const formRef = useRef<HTMLFormElement>(null);
  const [errors, setErrors] = useState<Errors>({});
  const [alert, setAlert] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget)) as Record<FieldName, string>;
    const found = validate(values, ["email"]);
    setErrors(found);
    setAlert(null);
    if (Object.keys(found).length) return focusFirst(formRef.current, found);
    setPending(true);
    const email = values.email.trim();
    const { error } = await authClient.requestPasswordReset({ email, redirectTo: `/${locale}/reset-password` });
    setPending(false);
    if (error) return setAlert(describe(error));
    setSentTo(email); // the same confirmation whether or not the address has an account
  }

  if (sentTo) {
    return (
      <Notice title={t("forgotSentTitle")} body={t("forgotSentBody", { email: sentTo })}>
        <Link href="/sign-in" className={linkClass}>
          {t("signIn")}
        </Link>
      </Notice>
    );
  }

  return (
    <FormShell
      title={t("forgotTitle")}
      body={t("forgotBody")}
      footer={
        <Link href="/sign-in" className={linkClass}>
          {t("signIn")}
        </Link>
      }
    >
      <form ref={formRef} onSubmit={onSubmit} noValidate className="flex flex-col gap-5">
        <FormAlert>{alert}</FormAlert>
        <Field id="forgot-email" name="email" type="email" label={t("email")} autoComplete="username" ltr error={errors.email} required />
        <SubmitButton pending={pending} label={t("sendReset")} pendingLabel={t("sending")} />
      </form>
    </FormShell>
  );
}

/* ----------------------------------------------------------- reset password */

export function ResetPasswordForm({ token, invalid }: { token: string | null; invalid: boolean }) {
  const t = useTranslations("auth");
  const { validate, describe } = useAuthMessages();
  const formRef = useRef<HTMLFormElement>(null);
  const [errors, setErrors] = useState<Errors>({});
  const [alert, setAlert] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [state, setState] = useState<"form" | "done" | "invalid">(!token || invalid ? "invalid" : "form");

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget)) as Record<FieldName, string>;
    // Same rules as sign-up: treat as a new password.
    const found = validate({ ...values, name: "x" }, ["name", "password"]);
    delete found.name;
    setErrors(found);
    setAlert(null);
    if (Object.keys(found).length) return focusFirst(formRef.current, found);
    setPending(true);
    const { error } = await authClient.resetPassword({ newPassword: values.password, token: token! });
    setPending(false);
    if (!error) return setState("done");
    if (error.code === "INVALID_TOKEN") return setState("invalid");
    setAlert(describe(error));
  }

  if (state === "invalid") {
    return (
      <FormShell title={t("resetInvalidTitle")} body={t("resetInvalidBody")}>
        <Button asChild size="lg">
          <Link href="/forgot-password">{t("sendReset")}</Link>
        </Button>
      </FormShell>
    );
  }
  if (state === "done") {
    return (
      <Notice title={t("resetDoneTitle")} body={t("resetDoneBody")}>
        <Button asChild size="lg">
          <Link href="/sign-in">{t("signIn")}</Link>
        </Button>
      </Notice>
    );
  }
  return (
    <FormShell title={t("resetTitle")} body={t("resetBody")}>
      <form ref={formRef} onSubmit={onSubmit} noValidate className="flex flex-col gap-5">
        <FormAlert>{alert}</FormAlert>
        <PasswordField
          id="reset-password"
          name="password"
          label={t("newPassword")}
          autoComplete="new-password"
          hint={t("passwordHint")}
          error={errors.password}
          required
        />
        <SubmitButton pending={pending} label={t("saveReset")} pendingLabel={t("saving")} />
      </form>
    </FormShell>
  );
}

/* --------------------------------------------------------------- invitation */

type InvitationInfo = { organizationName: string; email: string; role: "admin" | "member"; hasAccount: boolean; session: "none" | "match" | "other" };

/** The page an invitation link opens. Joining happens when the person presses the button. */
export function AcceptInvitation({ token, legalVersion }: { token: string | null; legalVersion: string | null }) {
  const consent = useConsent(legalVersion);
  const locale = useLocale();
  const t = useTranslations("auth");
  const ti = useTranslations("auth.invite");
  const { validate, describe } = useAuthMessages();
  const formRef = useRef<HTMLFormElement>(null);
  const [info, setInfo] = useState<InvitationInfo | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "working" | "invalid">(token ? "loading" : "invalid");
  const [errors, setErrors] = useState<Errors>({});
  const [alert, setAlert] = useState<string | null>(null);

  const post = useCallback(async (path: string, body: object) => {
    try {
      const response = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const payload = (await response.json().catch(() => null)) as Record<string, unknown> | null;
      return { status: response.status, ok: response.ok, payload };
    } catch {
      return { status: 0, ok: false, payload: null };
    }
  }, []);

  const load = useCallback(async () => {
    const result = await post("/api/v1/invitations/lookup", { token });
    if (result.ok && result.payload) {
      setInfo(result.payload.invitation as InvitationInfo);
      setState("ready");
    } else if (result.status === 404 || result.status === 422) setState("invalid");
    else {
      setAlert(describe({ status: result.status }));
      setState("ready");
    }
  }, [post, token, describe]);

  useEffect(() => {
    if (!token) return;
    // Loads the invitation once: state is set after the request resolves.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
    // `load` changes identity with the translation helpers; the token is what matters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  /** Joins, then opens the application in the organization that was joined. */
  async function join(account?: { name: string; password: string }) {
    setState("working");
    setAlert(null);
    const result = await post("/api/v1/invitations/accept", { token, ...account, ...(account ? { ...consent.values, locale } : {}) });
    if (!result.ok) {
      if (result.status === 404) return setState("invalid");
      const code = (result.payload?.error as { code?: string } | undefined)?.code;
      setAlert(
        code !== "legal_acceptance_required" && (result.status === 401 || result.status === 403)
          ? ti("signInFirst")
          : describe({ status: result.status, code }),
      );
      return setState("ready");
    }
    const accepted = result.payload?.accepted as { organizationId: string; email: string };
    if (account) {
      const { error } = await authClient.signIn.email({ email: accepted.email, password: account.password });
      if (error) {
        // The account exists and is a member; only the automatic sign-in failed.
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination
        window.location.assign(`${window.location.pathname.split("/").slice(0, 2).join("/")}/sign-in`);
        return;
      }
    }
    storeOrganizationId(accepted.organizationId);
    // A full load: the application starts in the organization that was just joined.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.assign(`${window.location.pathname.split("/").slice(0, 2).join("/")}/app`);
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget)) as Record<FieldName, string>;
    const found = validate(values, ["name", "password"]);
    const agreed = consent.given();
    setErrors(found);
    if (Object.keys(found).length) return focusFirst(formRef.current, found);
    if (!agreed) return formRef.current?.querySelector<HTMLElement>('[name="legal"]')?.focus();
    void join({ name: values.name.trim(), password: values.password });
  }

  if (state === "invalid") {
    return (
      <Notice title={ti("invalidTitle")} body={ti("invalidBody")}>
        <Button asChild variant="outline">
          <Link href="/sign-in">{t("signIn")}</Link>
        </Button>
      </Notice>
    );
  }
  if (state === "loading" || !info) {
    return (
      <div role="status" className="flex items-center gap-3 text-secondary">
        <LoaderCircle className="animate-spin" aria-hidden />
        {ti("loading")}
        <FormAlert>{alert}</FormAlert>
      </div>
    );
  }

  const working = state === "working";
  const body = ti("body", { organization: info.organizationName, role: ti(`role.${info.role}`) });

  // Signed in as someone else: the invitation is for one address only.
  if (info.session === "other") {
    return (
      <FormShell title={ti("title")} body={body}>
        <div className="flex flex-col gap-5">
          <p className="rounded-control border border-border-strong bg-surface px-4 py-3 text-small text-secondary [overflow-wrap:anywhere]">
            {ti("otherAccount", { email: info.email })}
          </p>
          <Button
            size="lg"
            variant="outline"
            className="w-full"
            onClick={async () => {
              setState("loading");
              await authClient.signOut();
              await load();
            }}
          >
            {ti("signOut")}
          </Button>
        </div>
      </FormShell>
    );
  }

  if (info.session === "match") {
    return (
      <FormShell title={ti("title")} body={body}>
        <div className="flex flex-col gap-5">
          <FormAlert>{alert}</FormAlert>
          <Button size="lg" className="w-full disabled:opacity-80" disabled={working} onClick={() => void join()}>
            {working && <LoaderCircle className="animate-spin" aria-hidden />}
            {working ? ti("joining") : ti("join", { organization: info.organizationName })}
          </Button>
        </div>
      </FormShell>
    );
  }

  if (info.hasAccount) {
    return (
      <FormShell title={ti("title")} body={body}>
        <div className="flex flex-col gap-5">
          <p className="rounded-control border border-border-strong bg-surface px-4 py-3 text-small text-secondary [overflow-wrap:anywhere]">
            {ti("hasAccount", { email: info.email })}
          </p>
          <Button asChild size="lg" className="w-full">
            <Link href="/sign-in" onClick={() => token && pendingInvitation.put(token)}>
              {ti("signInToJoin")}
            </Link>
          </Button>
        </div>
      </FormShell>
    );
  }

  return (
    <FormShell title={ti("title")} body={body}>
      <form ref={formRef} onSubmit={onSubmit} noValidate className="flex flex-col gap-5">
        <FormAlert>{alert}</FormAlert>
        <Field id="invite-email" name="email" type="email" label={t("email")} value={info.email} readOnly ltr hint={ti("emailHint")} />
        <Field id="invite-name" name="name" label={t("name")} autoComplete="name" error={errors.name} required />
        <PasswordField
          id="invite-password"
          name="password"
          label={t("password")}
          autoComplete="new-password"
          hint={t("passwordHint")}
          error={errors.password}
          required
        />
        {consent.field}
        <SubmitButton pending={working} label={ti("createAndJoin")} pendingLabel={ti("joining")} />
      </form>
    </FormShell>
  );
}
