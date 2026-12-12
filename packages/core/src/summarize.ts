import {
  buildSummaryRequest,
  buildVerificationRequest,
  describeRejections,
  leadingOverlap,
  parseSummaryReply,
  parseVerificationReply,
  splitSentences,
  type ChatRequest,
  type SummaryPassage,
} from "@hilatech-ks/ai";
import {
  getDocument,
  getDocumentSummary,
  listDocumentChunks,
  recordUsage,
  saveDocumentSummary,
  withTenant,
  type StoredSummary,
  type TenantContext,
} from "@hilatech-ks/database";
import { AppError, log } from "@hilatech-ks/shared";
import { reserveAiBudget, settleAiBudget } from "./budget.ts";
import type { Services } from "./services.ts";

export type SummaryView = { locale: "he" | "en"; createdAt: Date; pipelineMode: "live" | "sample"; content: StoredSummary };

const locationOf = (chunk: { pageNumber: number | null; sectionPath: string[] | null }) =>
  chunk.pageNumber ? `page ${chunk.pageNumber}` : chunk.sectionPath?.length ? `section ${chunk.sectionPath.join(" > ")}` : null;

export async function readSummary(services: Services, ctx: TenantContext, documentId: string, locale: "he" | "en"): Promise<SummaryView | null> {
  const row = await withTenant(services.db, ctx.organizationId, (tx) => getDocumentSummary(tx, ctx, documentId, locale));
  return row ? { locale: row.locale, createdAt: row.createdAt, pipelineMode: row.providerKind === "live" ? "live" : "sample", content: row.content } : null;
}

/**
 * Marks the most important passages of ONE document and summarizes it.
 *
 * Unlike answering, nothing is retrieved: the model reads every passage of the document, so the
 * summary covers all of it. A document too long for one call is refused rather than cut short.
 * Consecutive passages repeat a few sentences (the chunker's overlap); the model is sent each
 * sentence once, with a number. It chooses sentences by number, so a highlight is always the
 * document's own text, exactly.
 *
 * A second call then checks the first: each point is read again next to the sentences it was
 * written from, and a point that says more than they do is dropped. An overview that is not
 * supported is replaced by the first points that are. If the check itself cannot be read, nothing
 * is saved: a summary is shown only after it was checked.
 */
const VERIFY_MAX_OUTPUT_TOKENS = 600;
const estimateTokens = (chars: number) => Math.ceil(chars / 3);

export async function summarizeDocument(
  services: Services,
  ctx: TenantContext,
  input: { documentId: string; locale: "he" | "en"; userId: string | null; correlationId: string; signal?: AbortSignal },
): Promise<SummaryView> {
  const { config, db, chat } = services;
  if (!chat) throw new AppError("provider_not_configured", "Summarizing is not configured");

  const loaded = await withTenant(db, ctx.organizationId, async (tx) => {
    const document = await getDocument(tx, ctx, input.documentId);
    if (!document || document.status !== "ready") return null;
    return { document, chunks: await listDocumentChunks(tx, ctx, input.documentId) };
  });
  if (!loaded || loaded.chunks.length === 0) throw new AppError("not_found");
  const chunks = [...loaded.chunks].sort((a, b) => a.chunkIndex - b.chunkIndex);

  const passages: SummaryPassage[] = chunks.map((chunk, i) => ({
    label: `P${i + 1}`,
    location: locationOf(chunk),
    text: chunk.text,
    overlap: i > 0 ? leadingOverlap(chunks[i - 1]!.text, chunk.text) : 0,
  }));
  const chunkIdOf = new Map(chunks.map((chunk, i) => [`P${i + 1}`, chunk.id]));
  const sentences = splitSentences(passages);
  // The sentence numbers add a few tokens per sentence to what the chunks hold.
  const inputTokens = chunks.reduce((sum, chunk) => sum + chunk.tokenEstimate, 0) + sentences.length * 3 + 1200;
  if (inputTokens > config.SUMMARY_MAX_INPUT_TOKENS) {
    throw new AppError("payload_too_large", "The document is too long to summarize in one pass");
  }
  const request = buildSummaryRequest({ title: loaded.document.title, passages, sentences, language: input.locale, maxOutputTokens: config.SUMMARY_MAX_OUTPUT_TOKENS });
  // The check reads the points and their sentences only: at most what the first call may write, plus the chosen sentences.
  const verifyInputTokens = config.SUMMARY_MAX_OUTPUT_TOKENS + 4000;

  const reservation = await reserveAiBudget(
    services,
    ctx.organizationId,
    { inputTokens: inputTokens + verifyInputTokens, outputTokens: config.SUMMARY_MAX_OUTPUT_TOKENS + VERIFY_MAX_OUTPUT_TOKENS },
    "summarizing this document",
  );
  const spend = { inputTokens: 0, outputTokens: 0 };
  /** One model call; its tokens are added to what this summary spent. */
  const call = async (chatRequest: ChatRequest, estimatedInput: number) => {
    let text = "";
    let stop: string | null = null;
    let reported = false;
    try {
      for await (const event of chat.streamAnswer(chatRequest, input.signal)) {
        if (event.type === "text") text += event.text;
        else {
          stop = event.stopReason;
          reported = true;
          spend.inputTokens += event.inputTokens ?? estimatedInput;
          spend.outputTokens += event.outputTokens ?? Math.ceil(text.length / 2);
        }
      }
    } finally {
      // Charged from the first byte sent, when the provider reported nothing.
      if (!reported) spend.inputTokens += estimatedInput;
    }
    return { text, stop };
  };

  let draft: ReturnType<typeof parseSummaryReply> = null;
  let verdict: ReturnType<typeof parseVerificationReply> = null;
  let reply = "";
  let stopReason: string | null = null;
  try {
    ({ text: reply, stop: stopReason } = await call(request, inputTokens));
    if (stopReason !== "max_tokens") draft = parseSummaryReply(reply, sentences);
    if (draft && draft.points.length > 0) {
      const sentenceText = new Map(sentences.map((sentence) => [sentence.n, sentence.text]));
      const points = draft.points.map((point) => ({ text: point.text, evidence: point.sentences.map((n) => sentenceText.get(n)!) }));
      const verification = buildVerificationRequest({ overview: draft.overview, points, maxOutputTokens: VERIFY_MAX_OUTPUT_TOKENS });
      const checked = await call(verification, estimateTokens(verification.system.length + verification.user.length));
      verdict = parseVerificationReply(checked.text, draft.points.length);
    }
  } finally {
    await settleAiBudget(services, reservation, spend);
    await withTenant(db, ctx.organizationId, (tx) =>
      recordUsage(tx, {
        organizationId: ctx.organizationId, workspaceId: ctx.workspaceId, userId: input.userId, kind: "document_summary",
        provider: chat.descriptor.provider, modelId: chat.descriptor.modelId, providerKind: chat.descriptor.kind,
        inputTokens: spend.inputTokens, outputTokens: spend.outputTokens, units: 1, documentId: input.documentId, correlationId: input.correlationId,
      }),
    ).catch(() => {});
  }

  if (stopReason === "max_tokens") throw new AppError("provider_error", "The summary was cut off before it was complete");
  if (!draft || draft.points.length === 0) {
    if (draft?.rejections.length) log("warn", "summary.rejections", { documentId: input.documentId, passages: passages.length, ...describeRejections(draft), correlationId: input.correlationId });
    log("warn", "summary.unusable", { documentId: input.documentId, parsed: Boolean(draft), replyChars: reply.length, stopReason, correlationId: input.correlationId });
    throw new AppError("provider_error", "No summary point could be matched to the document's text");
  }
  if (!verdict) {
    log("warn", "summary.unverified", { documentId: input.documentId, points: draft.points.length, correlationId: input.correlationId });
    throw new AppError("provider_error", "The summary could not be checked against the document");
  }
  // Keep only the points the second reading confirmed.
  const support = verdict.points;
  const proposed = draft.points.length;
  draft.points = draft.points.filter((_, index) => {
    if (support[index]) return true;
    draft.rejectedPoints += 1;
    draft.rejections.push({ kind: "point", point: index + 1, reason: "not_supported" });
    return false;
  });
  if (draft.rejections.length > 0) {
    log("warn", "summary.rejections", { documentId: input.documentId, passages: passages.length, ...describeRejections(draft), correlationId: input.correlationId });
  }
  if (draft.points.length === 0) {
    log("warn", "summary.unusable", { documentId: input.documentId, parsed: true, proposed, supported: 0, correlationId: input.correlationId });
    throw new AppError("provider_error", "No summary point was supported by the document's text");
  }
  // An overview that says more than the points do is replaced by the first points that were confirmed.
  const overview = verdict.overview ? draft.overview : draft.points.slice(0, 3).map((point) => point.text).join(" ");
  const content: StoredSummary = {
    overview,
    points: draft.points.map((point) => ({
      text: point.text,
      highlights: point.quotes.map((quote) => ({ chunkId: chunkIdOf.get(quote.label)!, start: quote.start, end: quote.end })),
    })),
    rejectedQuotes: draft.rejectedQuotes,
    rejectedPoints: draft.rejectedPoints,
    checked: true,
  };
  const row = await withTenant(db, ctx.organizationId, async (tx) => {
    // The document may have been deleted while the model was reading it.
    if (!(await getDocument(tx, ctx, input.documentId))) throw new AppError("not_found");
    return saveDocumentSummary(tx, ctx, {
      documentId: input.documentId, locale: input.locale, provider: chat.descriptor.provider, modelId: chat.descriptor.modelId,
      providerKind: chat.descriptor.kind, content, createdByUserId: input.userId,
    });
  });
  log("info", "summary.saved", {
    documentId: input.documentId, points: content.points.length, rejectedQuotes: content.rejectedQuotes, rejectedPoints: content.rejectedPoints,
    overviewReplaced: !verdict.overview, correlationId: input.correlationId,
  });
  return { locale: row.locale, createdAt: row.createdAt, pipelineMode: row.providerKind === "live" ? "live" : "sample", content: row.content };
}
