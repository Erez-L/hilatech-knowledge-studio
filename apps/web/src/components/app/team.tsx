"use client";

import { LoaderCircle, MailPlus, Trash2, X } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { ApiError, type InvitationView, type MemberView, type Role } from "@/lib/api";
import { cn } from "@/lib/cn";
import { TeamArt } from "@/components/shared/illustrations";
import { PageBanner, TONES, toneAt } from "@/components/shared/tones";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { inputClass } from "@/components/ui/field";
import { useApp } from "./app-provider";
import { OpenNavigationButton } from "./app-shell";

const selectClass = "min-h-11 rounded-control border border-border-strong bg-surface px-3 text-small font-semibold text-foreground disabled:opacity-60";

/**
 * The people of the organization. Everyone sees the list; owners and administrators invite
 * people by email, change roles and remove members. Nobody is added without accepting an invitation.
 */
export function Team() {
  const t = useTranslations("app.team");
  const tr = useTranslations("app.nav.role");
  const locale = useLocale() as "he" | "en";
  const { api, me, handleAuthError } = useApp();
  const canManage = Boolean(me?.capabilities.manageMembers);

  const [members, setMembers] = useState<MemberView[] | null>(null);
  const [invitations, setInvitations] = useState<InvitationView[]>([]);
  const [failed, setFailed] = useState(false);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<"admin" | "member">("member");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<MemberView | null>(null);

  const load = useCallback(
    async (signal?: AbortSignal) => {
      try {
        const [people, pending] = await Promise.all([api.members(signal), canManage ? api.invitations(signal) : Promise.resolve([])]);
        setMembers(people);
        setInvitations(pending);
        setFailed(false);
      } catch (cause) {
        if (signal?.aborted || handleAuthError(cause)) return;
        setFailed(true);
      }
    },
    [api, canManage, handleAuthError],
  );

  useEffect(() => {
    if (!me) return;
    const controller = new AbortController();
    // Loads once the person's role is known: state is set after the request resolves.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load(controller.signal);
    return () => controller.abort();
  }, [me, load]);

  /** `action` picks the wording for a conflict: an address that is already a member, or the last owner. */
  const run = async (work: () => Promise<void>, action: "invite" | "member") => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await work();
    } catch (cause) {
      if (!handleAuthError(cause)) {
        const code = cause instanceof ApiError ? cause.code : "internal";
        const key = code === "conflict" ? `errors.conflict_${action}` : `errors.${code}`;
        setError(t.has(key) ? t(key) : t("errors.internal"));
      }
    } finally {
      setBusy(false);
    }
  };

  const invite = (event: FormEvent) => {
    event.preventDefault();
    const address = email.trim();
    if (!address) return;
    // Checked here so the message is in the language of the page; the server checks again.
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) {
      setNotice(null);
      setError(t("errors.validation"));
      return;
    }
    void run(async () => {
      await api.invite(address, role, locale);
      setEmail("");
      setNotice(t("invited", { email: address }));
      await load();
    }, "invite");
  };

  const date = (iso: string) => new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(new Date(iso));
  // Only an owner changes an owner or grants ownership; the server enforces the same rule.
  const canChange = (member: MemberView) => canManage && (me?.role === "owner" || member.role !== "owner");
  const roles: Role[] = me?.role === "owner" ? ["owner", "admin", "member"] : ["admin", "member"];

  return (
    <main className="relative flex min-w-0 flex-1 flex-col">
      <header className="flex h-16 shrink-0 items-center gap-2 border-b border-border px-3 sm:px-5">
        <OpenNavigationButton />
        <p className="text-[0.9375rem] font-bold">{t("title")}</p>
      </header>

      <div className="scroll-quiet min-h-0 flex-1 overflow-y-auto">
        <div className="app-rise mx-auto w-full max-w-[52rem] px-4 py-8 sm:px-8 sm:py-10">
          <PageBanner tone="teal" title={t("title")} body={me ? t("body", { organization: me.organization.name }) : null} art={<TeamArt />} />

          {canManage ? (
            <section aria-labelledby="invite-title" className="mt-8 rounded-panel border border-border bg-surface p-5">
              <h2 id="invite-title" className="type-h3">
                {t("inviteTitle")}
              </h2>
              <p className="mt-1 text-small text-secondary">{t("inviteBody")}</p>
              <form noValidate onSubmit={invite} className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-end">
                <label className="flex min-w-0 flex-1 flex-col gap-2">
                  <span className="text-small font-semibold">{t("email")}</span>
                  <input
                    type="email"
                    name="email"
                    required
                    maxLength={254}
                    autoComplete="off"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    placeholder="name@company.com"
                    className={`${inputClass} ltr-run text-start`}
                  />
                </label>
                <label className="flex flex-col gap-2">
                  <span className="text-small font-semibold">{t("role")}</span>
                  <select value={role} onChange={(event) => setRole(event.target.value as "admin" | "member")} className={`${selectClass} h-12`}>
                    <option value="member">{tr("member")}</option>
                    <option value="admin">{tr("admin")}</option>
                  </select>
                </label>
                <Button type="submit" size="lg" disabled={busy || !email.trim()}>
                  {busy ? <LoaderCircle className="animate-spin" aria-hidden /> : <MailPlus aria-hidden />}
                  {t("send")}
                </Button>
              </form>
              <p className="mt-3 text-label text-tertiary">{t("roleHint")}</p>
            </section>
          ) : null}

          <p role="alert" className="mt-4 rounded-control border border-danger/40 bg-danger-surface px-4 py-3 text-small font-medium text-danger empty:hidden">
            {error}
          </p>
          <p role="status" className="mt-4 rounded-control border border-border-strong bg-surface px-4 py-3 text-small font-medium empty:hidden">
            {notice}
          </p>

          {canManage && invitations.length > 0 ? (
            <section aria-labelledby="pending-title" className="mt-8">
              <h2 id="pending-title" className="type-h3">
                {t("pendingTitle")}
              </h2>
              <ul className="mt-3 divide-y divide-border rounded-panel border border-border bg-surface">
                {invitations.map((invitation) => (
                  <li key={invitation.id} className="app-row [--row-edge:0.25rem] flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3">
                    <div className="min-w-0 flex-1">
                      <p className="ltr-run truncate-start text-start text-small font-semibold rtl:text-end">{invitation.email}</p>
                      <p className="text-label text-tertiary">
                        {tr(invitation.role)} · {invitation.expired ? t("expired") : t("expires", { date: date(invitation.expiresAt) })}
                      </p>
                    </div>
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={busy}
                      onClick={() =>
                        void run(async () => {
                          await api.invite(invitation.email, invitation.role, locale);
                          setNotice(t("invited", { email: invitation.email }));
                          await load();
                        }, "invite")
                      }
                    >
                      {t("resend")}
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={busy}
                      aria-label={t("revokeLabel", { email: invitation.email })}
                      onClick={() =>
                        void run(async () => {
                          await api.revokeInvitation(invitation.id);
                          await load();
                        }, "invite")
                      }
                    >
                      <X aria-hidden />
                      {t("revoke")}
                    </Button>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          <section aria-labelledby="members-title" className="mt-8">
            <h2 id="members-title" className="type-h3">
              {t("membersTitle")}
            </h2>
            {failed ? (
              <p role="alert" className="mt-3 text-small text-danger">
                {t("errors.load")}
              </p>
            ) : members === null ? (
              <div className="mt-3 flex flex-col gap-2" aria-hidden>
                <span className="skeleton h-12 w-full" />
                <span className="skeleton h-12 w-full" />
              </div>
            ) : (
              <ul className="mt-3 divide-y divide-border rounded-panel border border-border bg-surface">
                {members.map((member, index) => {
                  const self = member.userId === me?.user.id;
                  return (
                    <li key={member.userId} className="app-row [--row-edge:0.25rem] flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
                      <span aria-hidden className={cn("inline-flex size-10 shrink-0 items-center justify-center rounded-full text-small font-bold text-on-colour", TONES[toneAt(index)].solid)}>
                        {[...(member.name || member.email).trim()][0]?.toUpperCase()}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p dir="auto" className="truncate-start text-small font-semibold">
                          {member.name || member.email}
                          {self ? <span className="ms-2 text-label font-medium text-tertiary">{t("you")}</span> : null}
                        </p>
                        <p className="ltr-run truncate-start text-start text-label text-tertiary rtl:text-end">{member.email}</p>
                      </div>
                      {canChange(member) ? (
                        <>
                          <select
                            aria-label={t("roleOf", { name: member.name || member.email })}
                            value={member.role}
                            disabled={busy}
                            onChange={(event) =>
                              void run(async () => {
                                await api.changeMemberRole(member.userId, event.target.value as Role);
                                await load();
                              }, "member")
                            }
                            className={selectClass}
                          >
                            {roles.map((option) => (
                              <option key={option} value={option}>
                                {tr(option)}
                              </option>
                            ))}
                          </select>
                          {self ? (
                            // Nobody removes themselves by a slip of the hand; another manager does it.
                            <span className="size-11" aria-hidden />
                          ) : (
                            <Button
                              variant="ghost"
                              size="icon"
                              disabled={busy}
                              aria-label={t("removeLabel", { name: member.name || member.email })}
                              onClick={() => setConfirm(member)}
                            >
                              <Trash2 aria-hidden />
                            </Button>
                          )}
                        </>
                      ) : (
                        <span className="text-small text-secondary">{tr(member.role)}</span>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>
      </div>

      <ConfirmDialog
        open={confirm !== null}
        title={t("removeTitle")}
        body={confirm ? t("removeBody", { name: confirm.name || confirm.email }) : ""}
        confirmLabel={t("remove")}
        cancelLabel={t("cancel")}
        busyLabel={t("removing")}
        busy={busy}
        danger
        onConfirm={() => {
          const target = confirm;
          if (!target) return;
          void run(async () => {
            await api.removeMember(target.userId);
            await load();
          }, "member").then(() => setConfirm(null));
        }}
        onCancel={() => setConfirm(null)}
      />
    </main>
  );
}
