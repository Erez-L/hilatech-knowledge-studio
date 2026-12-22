"use client";

import { Check, FolderPlus, Folders, Pencil, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { cn } from "@/lib/cn";
import { ApiError } from "@/lib/api";
import { TONES, toneAt } from "@/components/shared/tones";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { useApp } from "./app-provider";

/**
 * Projects keep subjects apart: each has its own documents and conversations, and a question is
 * answered from the active project only. Switching reloads the application in the chosen project.
 */
export function ProjectSwitcher() {
  const t = useTranslations("app.projects");
  const { me, api, projects, switchProject, refreshProjects, handleAuthError } = useApp();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<{ id: string; name: string } | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const confirming = confirm !== null;

  // Escape closes the rename field first, then the list, wherever the focus is; so does a press outside the list.
  useEffect(() => {
    if (!open || confirming) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      if (editing) setEditing(null);
      else {
        setOpen(false);
        trigger.current?.focus();
      }
    };
    const onPress = (event: PointerEvent) => {
      if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPress);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPress);
    };
  }, [open, editing, confirming]);

  if (!me || !projects) return null;
  const activeIndex = projects.findIndex((project) => project.id === me.project.id);
  // The list is refreshed after a rename; `me` still carries the name from when the page loaded.
  const activeName = projects[activeIndex]?.name ?? me.project.name;
  const canManage = me.capabilities.manageProjects;

  /** `action` tells apart the two reasons for a conflict: too many projects, or a project that is not empty. */
  const run = async (work: () => Promise<void>, action: "create" | "rename" | "delete") => {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (cause) {
      if (!handleAuthError(cause)) {
        const code = cause instanceof ApiError ? cause.code : "internal";
        const key = code === "conflict" && action !== "rename" ? `errors.conflict_${action}` : `errors.${code}`;
        setError(t.has(key) ? t(key) : t("errors.internal"));
      }
    } finally {
      setBusy(false);
    }
  };

  const create = (event: FormEvent) => {
    event.preventDefault();
    const clean = name.trim();
    if (!clean) return;
    void run(async () => {
      const project = await api.createProject(clean);
      switchProject(project.id);
    }, "create");
  };

  const rename = (event: FormEvent, id: string) => {
    event.preventDefault();
    const clean = editName.trim();
    if (!clean) return;
    void run(async () => {
      await api.renameProject(id, clean);
      setEditing(null);
      await refreshProjects();
    }, "rename");
  };

  const remove = async () => {
    if (!confirm) return;
    await run(async () => {
      await api.deleteProject(confirm.id);
      await refreshProjects();
    }, "delete");
    setConfirm(null);
  };

  return (
    <div ref={root} className="shrink-0 px-4 pb-3">
      <button
        ref={trigger}
        type="button"
        aria-expanded={open}
        aria-controls="project-panel"
        onClick={() => setOpen((value) => !value)}
        className="flex min-h-11 w-full items-center gap-3 rounded-control border border-border bg-surface px-2 py-1.5 text-start text-small font-semibold text-foreground hover:bg-hover"
      >
        <span aria-hidden className={cn("inline-flex size-8 shrink-0 items-center justify-center rounded-[0.625rem] text-on-colour", TONES[toneAt(activeIndex)].solid)}>
          <Folders className="size-4" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-label font-semibold text-tertiary">{t("label")}</span>
          <span className="block truncate" dir="auto">{activeName}</span>
        </span>
      </button>

      {open ? (
        <div id="project-panel" className="mt-2 rounded-control border border-border bg-surface p-2">
          <ul className="flex flex-col gap-0.5">
            {projects.map((project, index) => {
              const current = project.id === me.project.id;
              return (
                <li key={project.id} className="group flex items-center gap-1">
                  {editing === project.id ? (
                    <form onSubmit={(event) => rename(event, project.id)} className="flex min-w-0 flex-1 gap-1">
                      <input
                        autoFocus
                        dir="auto"
                        value={editName}
                        maxLength={120}
                        onChange={(event) => setEditName(event.target.value)}
                        aria-label={t("renameLabel")}
                        className="min-h-9 min-w-0 flex-1 rounded-control border border-border bg-background px-2 text-small"
                      />
                      <button type="submit" disabled={busy} className="min-h-9 rounded-control px-2 text-small font-semibold text-foreground hover:bg-hover">
                        {t("save")}
                      </button>
                    </form>
                  ) : (
                    <>
                      <button
                        type="button"
                        aria-current={current ? "true" : undefined}
                        onClick={() => (current ? setOpen(false) : switchProject(project.id))}
                        className={cn(
                          "flex min-h-9 min-w-0 flex-1 items-center gap-2 rounded-control px-2 text-start text-small",
                          current ? "font-semibold text-foreground" : "text-secondary hover:bg-hover hover:text-foreground",
                        )}
                      >
                        <Check className={cn("size-4 shrink-0", current ? "opacity-100" : "opacity-0")} aria-hidden />
                        <span aria-hidden className={cn("size-2.5 shrink-0 rounded-full", TONES[toneAt(index)].solid)} />
                        <span className="min-w-0 flex-1 truncate" dir="auto">{project.name}</span>
                        <span className="shrink-0 text-label text-tertiary">{t("documentCount", { count: project.documentCount })}</span>
                      </button>
                      {canManage ? (
                        <>
                          <button
                            type="button"
                            aria-label={t("rename", { name: project.name })}
                            onClick={() => {
                              setEditing(project.id);
                              setEditName(project.name);
                            }}
                            className="grid size-10 shrink-0 place-items-center rounded-control text-tertiary hover:bg-hover hover:text-foreground"
                          >
                            <Pencil className="size-3.5" aria-hidden />
                          </button>
                          {!project.isDefault && project.documentCount === 0 && !current ? (
                            <button
                              type="button"
                              disabled={busy}
                              aria-label={t("delete", { name: project.name })}
                              onClick={() => setConfirm({ id: project.id, name: project.name })}
                              className="grid size-10 shrink-0 place-items-center rounded-control text-tertiary hover:bg-hover hover:text-danger"
                            >
                              <Trash2 className="size-3.5" aria-hidden />
                            </button>
                          ) : null}
                        </>
                      ) : null}
                    </>
                  )}
                </li>
              );
            })}
          </ul>

          {canManage ? (
            <form onSubmit={create} className="mt-2 flex gap-1 border-t border-border pt-2">
              <input
                dir="auto"
                value={name}
                maxLength={120}
                onChange={(event) => setName(event.target.value)}
                placeholder={t("newPlaceholder")}
                aria-label={t("newPlaceholder")}
                className="min-h-9 min-w-0 flex-1 rounded-control border border-border bg-background px-2 text-small"
              />
              <button
                type="submit"
                disabled={busy || !name.trim()}
                aria-label={t("create")}
                className="grid size-9 shrink-0 place-items-center rounded-control text-foreground hover:bg-hover disabled:opacity-40"
              >
                <FolderPlus className="size-4" aria-hidden />
              </button>
            </form>
          ) : null}
          {error ? <p role="alert" className="mt-2 px-1 text-label text-danger">{error}</p> : null}
          <p className="mt-2 px-1 text-label leading-relaxed text-tertiary">{t("hint")}</p>
        </div>
      ) : null}
      <ConfirmDialog
        open={confirm !== null}
        title={t("deleteTitle")}
        body={confirm ? t("deleteBody", { name: confirm.name }) : ""}
        confirmLabel={t("confirmDelete")}
        cancelLabel={t("cancel")}
        busyLabel={t("deleting")}
        busy={busy}
        danger
        onConfirm={() => void remove()}
        onCancel={() => setConfirm(null)}
      />
    </div>
  );
}
