/** Typed browser client for the application's own API. All requests are same-origin and carry the session cookie. */
import type { ConversationView, DocumentView, MessageView } from "@/server/views";

export type { ConversationView, DocumentView, MessageView };

export class ApiError extends Error {
  constructor(
    readonly code: string,
    readonly status: number,
    readonly retryAfter: number | null = null,
  ) {
    super(code);
  }
}

async function parse<T>(response: Response): Promise<T> {
  if (response.ok) return (await response.json()) as T;
  const body = (await response.json().catch(() => null)) as { error?: { code?: string } } | null;
  throw new ApiError(body?.error?.code ?? "internal", response.status, Number(response.headers.get("retry-after")) || null);
}

/**
 * The project the browser is working in. Kept in localStorage so it survives reloads; the server
 * checks that it belongs to the caller's organization and otherwise uses the default project.
 */
const PROJECT_KEY = "hks-project";
const PROJECT_HEADER = "x-hks-project";
export function storedProjectId(): string | null {
  try {
    return window.localStorage.getItem(PROJECT_KEY);
  } catch {
    return null;
  }
}
export function storeProjectId(id: string) {
  try {
    window.localStorage.setItem(PROJECT_KEY, id);
  } catch {
    /* storage unavailable: the default project is used */
  }
}
/**
 * The organization the browser is working in, for a person who belongs to more than one. Kept
 * like the project; the server uses it only when the caller is a member of that organization.
 */
const ORGANIZATION_KEY = "hks-organization";
const ORGANIZATION_HEADER = "x-hks-organization";
export function storedOrganizationId(): string | null {
  try {
    return window.localStorage.getItem(ORGANIZATION_KEY);
  } catch {
    return null;
  }
}
/** Projects belong to one organization, so choosing an organization forgets the chosen project. */
export function storeOrganizationId(id: string) {
  try {
    window.localStorage.setItem(ORGANIZATION_KEY, id);
    window.localStorage.removeItem(PROJECT_KEY);
  } catch {
    /* storage unavailable: the first organization is used */
  }
}
/** Forgets the chosen organization and project, when the account they belonged to is deleted. */
export function forgetStoredWorkspace() {
  try {
    window.localStorage.removeItem(ORGANIZATION_KEY);
    window.localStorage.removeItem(PROJECT_KEY);
  } catch {
    /* storage unavailable: nothing was stored */
  }
}
const projectHeaders = (extra: Record<string, string> = {}): Record<string, string> => {
  if (typeof window === "undefined") return extra;
  const headers = { ...extra };
  const organization = storedOrganizationId();
  const project = storedProjectId();
  if (organization) headers[ORGANIZATION_HEADER] = organization;
  if (project) headers[PROJECT_HEADER] = project;
  return headers;
};
/** For URLs the browser loads by itself (images, downloads), where no header can be sent. */
const withProject = (url: string) => {
  if (typeof window === "undefined") return url;
  const query = new URLSearchParams();
  const organization = storedOrganizationId();
  const project = storedProjectId();
  if (organization) query.set("organization", organization);
  if (project) query.set("project", project);
  const text = query.toString();
  return text ? `${url}${url.includes("?") ? "&" : "?"}${text}` : url;
};

const get = <T>(url: string, signal?: AbortSignal) => fetch(url, { signal, cache: "no-store", headers: projectHeaders() }).then((r) => parse<T>(r));
const send = <T>(url: string, method: string, body?: unknown) =>
  fetch(url, {
    method,
    headers: projectHeaders(body === undefined ? {} : { "content-type": "application/json" }),
    body: body === undefined ? undefined : JSON.stringify(body),
  }).then((r) => parse<T>(r));

export type Role = "owner" | "admin" | "member";
export type MemberView = { userId: string; email: string; name: string | null; role: Role; joinedAt: string };
export type InvitationView = { id: string; email: string; role: "admin" | "member"; createdAt: string; expiresAt: string; expired: boolean };

/** The signed-in person's account and what deleting it would do to each of their organizations. */
export type AccountView = {
  email: string;
  organizations: { id: string; name: string; outcome: "delete" | "leave" | "blocked"; documentCount: number }[];
};

export type ProjectView = { id: string; name: string; documentCount: number; isDefault: boolean };

export type Me = {
  user: { id: string; email: string; name: string | null; locale: "he" | "en" };
  organization: { id: string; name: string; kind: "standard" | "demo" };
  project: { id: string; name: string };
  role: "owner" | "admin" | "member";
  /** Every organization the person belongs to. Absent in the demo. */
  organizations?: { id: string; name: string; role: Role }[];
  capabilities: { upload: boolean; deleteAnyDocument: boolean; manageMembers: boolean; manageProjects: boolean };
  pipeline: { mode: "live" | "sample" | "unconfigured"; answering: boolean; indexing: boolean };
  limits: { uploadMaxBytes: number; scannedPdfPages: number; questionsPerDay: number; questionMaxChars: number };
};

export type SourceView = {
  label: string;
  ordinal: number;
  chunkId: string | null;
  documentId: string | null;
  documentTitle: string | null;
  fileType?: string;
  pageNumber: number | null;
  sectionPath: string[] | null;
  excerpt: string | null;
  sourceState?: "available" | "removed";
};

export type DocumentContent = {
  document: { id: string; title: string; fileType: string; pageCount: number | null; status: string };
  page: number | null;
  chunks: { id: string; index: number; pageNumber: number | null; pageEnd: number | null; sectionPath: string[] | null; text: string }[];
  /** Set when the document is now in another project of the organization than the active one. */
  movedTo?: { id: string; name: string } | null;
};

export type SummaryView = {
  locale: "he" | "en";
  createdAt: string;
  pipelineMode: "live" | "sample";
  content: {
    overview: string;
    /** Highlights are character offsets into the text of one chunk of the document. */
    points: { text: string; highlights: { chunkId: string; start: number; end: number }[] }[];
    rejectedQuotes: number;
    rejectedPoints: number;
    /** Absent on summaries saved before the second reading existed. */
    checked?: boolean;
  };
};

export type ChatEvent =
  | { type: "start"; conversationId: string; userMessageId: string; pipelineMode: "live" | "sample" }
  | { type: "text"; text: string }
  | { type: "citation"; source: SourceView }
  | { type: "marker"; label: string }
  | { type: "done"; messageId: string; status: "complete" | "cancelled"; answerStatus: "answered" | "insufficient_evidence" | "uncited"; sources: SourceView[] }
  | { type: "error"; code: string; messageId: string | null };

export type Scope = "app" | "demo";

/**
 * The API client for one scope. "app" is the signed-in application; "demo" is
 * the public demo, which is read-only and has no library, history or usage API.
 */
export function createApi(scope: Scope) {
  const base = scope === "demo" ? "/api/v1/demo" : "/api/v1";
  type DemoStatus = { available: true; me: Me; documents: DocumentView[] };
  // The account and the documents come from the same answer. Two readers that ask at the same time share one request.
  let demoRequest: Promise<DemoStatus> | null = null;
  const demoStatus = async (signal?: AbortSignal) => {
    demoRequest ??= get<{ available: boolean; me?: Me; documents?: DocumentView[] }>(base)
      .then((status) => {
        if (!status.available || !status.me) throw new ApiError("not_configured", 503);
        return status as DemoStatus;
      })
      .finally(() => {
        demoRequest = null;
      });
    // Not passed to the shared request: one reader leaving must not cancel it for the other.
    const status = await demoRequest;
    signal?.throwIfAborted();
    return status;
  };
  return {
  scope,
  urls: {
    pageImage: (documentId: string, page: number) => withProject(`${base}/documents/${documentId}/pages/${page}`),
    /** The original file can be downloaded in the app only. */
    file: (documentId: string) => (scope === "app" ? withProject(`${base}/documents/${documentId}/file`) : null),
  },
  me: (signal?: AbortSignal) => (scope === "demo" ? demoStatus(signal).then((s) => s.me) : get<Me>(`${base}/me`, signal)),
  documents: (query = "", signal?: AbortSignal) =>
    scope === "demo"
      ? demoStatus(signal).then((s) => s.documents)
      : get<{ documents: DocumentView[] }>(`${base}/documents${query ? `?q=${encodeURIComponent(query)}` : ""}`, signal).then((r) => r.documents),
  projects: (signal?: AbortSignal) =>
    scope === "demo"
      ? Promise.resolve([] as ProjectView[])
      : get<{ activeProjectId: string; projects: ProjectView[] }>(`${base}/projects`, signal).then((r) => r.projects),
  createProject: (name: string) => send<{ project: ProjectView }>(`${base}/projects`, "POST", { name }).then((r) => r.project),
  renameProject: (id: string, name: string) => send<{ project: { id: string; name: string } }>(`${base}/projects/${id}`, "PATCH", { name }),
  deleteProject: (id: string) => send<{ deleted: true }>(`${base}/projects/${id}`, "DELETE"),
  account: (signal?: AbortSignal) => get<AccountView>(`${base}/account`, signal),
  deleteAccount: (password: string, organizationIds: string[]) => send<{ deleted: true }>(`${base}/account`, "DELETE", { password, organizationIds }),
  members: (signal?: AbortSignal) => get<{ members: MemberView[] }>(`${base}/members`, signal).then((r) => r.members),
  changeMemberRole: (userId: string, role: Role) => send<{ updated: true }>(`${base}/members/${userId}`, "PATCH", { role }),
  removeMember: (userId: string) => send<{ removed: true }>(`${base}/members/${userId}`, "DELETE"),
  invitations: (signal?: AbortSignal) => get<{ invitations: InvitationView[] }>(`${base}/invitations`, signal).then((r) => r.invitations),
  invite: (email: string, role: "admin" | "member", locale: "he" | "en") =>
    send<{ invitation: InvitationView }>(`${base}/invitations`, "POST", { email, role, locale }).then((r) => r.invitation),
  revokeInvitation: (id: string) => send<{ revoked: true }>(`${base}/invitations/${id}`, "DELETE"),
  moveDocument: (id: string, projectId: string) => send<{ moved: true }>(`${base}/documents/${id}/move`, "POST", { projectId }),
  deleteDocument: (id: string) => send<{ deleted: true }>(`${base}/documents/${id}`, "DELETE"),
  retryDocument: (id: string) => send<{ queued: true }>(`${base}/documents/${id}/retry`, "POST", {}),
  /** Where a passage sits on one PDF page, as fractions of the page. Empty when it cannot be placed. */
  pageHighlight: (documentId: string, page: number, chunkId: string, signal?: AbortSignal) =>
    get<{ page: number; rects: { x: number; y: number; width: number; height: number }[] }>(
      `${base}/documents/${documentId}/pages/${page}/highlight?chunk=${chunkId}`, signal,
    ),
  documentContent: (id: string, page?: number, signal?: AbortSignal) =>
    get<DocumentContent>(`${base}/documents/${id}/content${page ? `?page=${page}` : ""}`, signal),
  summary: (id: string, locale: "he" | "en", signal?: AbortSignal) =>
    get<{ summary: SummaryView }>(`${base}/documents/${id}/summary?locale=${locale}`, signal).then((r) => r.summary),
  summarize: (id: string, locale: "he" | "en") => send<{ summary: SummaryView }>(`${base}/documents/${id}/summary`, "POST", { locale }).then((r) => r.summary),
  conversations: (signal?: AbortSignal) =>
    scope === "demo"
      ? Promise.resolve([] as ConversationView[]) // the demo keeps no history list
      : get<{ conversations: ConversationView[] }>(`${base}/conversations`, signal).then((r) => r.conversations),
  conversation: (id: string, signal?: AbortSignal) =>
    get<{ conversation: ConversationView; messages: MessageView[] }>(`${base}/conversations/${id}`, signal),
  deleteConversation: (id: string) => send<{ deleted: true }>(`${base}/conversations/${id}`, "DELETE"),
  usage: (signal?: AbortSignal) =>
    scope === "demo"
      ? Promise.reject(new ApiError("not_found", 404))
      : get<{ today: { questions: number }; limits: { questionsPerDay: number } }>(`${base}/usage`, signal),

  /** Upload with progress. Resolves with the accepted document (not yet ready). */
  upload(file: File, onProgress: (fraction: number) => void, signal?: AbortSignal): Promise<DocumentView> {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open("POST", `${base}/documents`);
      for (const [header, value] of Object.entries(projectHeaders())) xhr.setRequestHeader(header, value);
      xhr.responseType = "json";
      xhr.upload.onprogress = (event) => event.lengthComputable && onProgress(event.loaded / event.total);
      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) resolve((xhr.response as { document: DocumentView }).document);
        else reject(new ApiError((xhr.response as { error?: { code?: string } } | null)?.error?.code ?? "internal", xhr.status));
      };
      xhr.onerror = () => reject(new ApiError("network", 0));
      xhr.onabort = () => reject(new ApiError("aborted", 0));
      signal?.addEventListener("abort", () => xhr.abort(), { once: true });
      const form = new FormData();
      form.append("file", file);
      xhr.send(form);
    });
  },

  /** Asks a question and yields the server's events as they arrive. */
  async *ask(
    input: { question: string; conversationId?: string; locale: "he" | "en"; documentIds?: string[]; allProjects?: boolean },
    signal: AbortSignal,
  ): AsyncGenerator<ChatEvent> {
    const response = await fetch(`${base}/chat`, {
      method: "POST",
      headers: projectHeaders({ "content-type": "application/json" }),
      body: JSON.stringify(input),
      signal,
    });
    if (!response.ok || !response.body) {
      const body = (await response.json().catch(() => null)) as { error?: { code?: string } } | null;
      throw new ApiError(body?.error?.code ?? "internal", response.status, Number(response.headers.get("retry-after")) || null);
    }
    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
    let buffer = "";
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += value;
      let boundary: number;
      while ((boundary = buffer.indexOf("\n\n")) !== -1) {
        const block = buffer.slice(0, boundary);
        buffer = buffer.slice(boundary + 2);
        if (block.startsWith("data: ")) yield JSON.parse(block.slice(6)) as ChatEvent;
      }
    }
  },
  };
}

export type Api = ReturnType<typeof createApi>;
