import { locatePassageOnPdfPage } from "@hilatech-ks/ai";
import { getChunks, withTenant } from "@hilatech-ks/database";
import { AppError } from "@hilatech-ks/shared";
import { findReadableDocument } from "@/server/cited-document";
import { requireContext } from "@/server/context";
import { enforceRateLimit, json, route, uuidParam } from "@/server/http";
import { getServices } from "@/server/services";

export const runtime = "nodejs";

/**
 * Where a passage of the document sits on one PDF page: rectangles, as fractions of the page, to
 * draw over the page image. `?chunk=<id>` names the passage. An empty list means the passage's
 * text was not found on the page (a scanned page has no text to match).
 */
export const GET = route<{ id: string; page: string }>(async ({ request, params, requestId }) => {
  const ctx = await requireContext(request);
  const id = uuidParam(params.id);
  const page = Number(params.page);
  if (!Number.isInteger(page) || page < 1) throw new AppError("not_found");
  const chunkId = uuidParam(new URL(request.url).searchParams.get("chunk") ?? "");
  await enforceRateLimit("page-render", ctx.user.id, 120, 60);

  const { db, storage } = getServices();
  const found = await findReadableDocument(ctx, id);
  if (!found || found.document.fileType !== "pdf") throw new AppError("not_found");
  if (found.document.pageCount !== null && page > found.document.pageCount) throw new AppError("not_found");
  const [chunk] = await withTenant(db, found.tenant.organizationId, (tx) => getChunks(tx, found.tenant, [chunkId]));
  // The passage must belong to this document; a passage of another one says nothing about this page.
  if (!chunk || chunk.documentId !== id) throw new AppError("not_found");

  const rects = await locatePassageOnPdfPage(await storage.get(found.document.storageKey), page, chunk.text);
  return json({ page, rects }, requestId);
});
