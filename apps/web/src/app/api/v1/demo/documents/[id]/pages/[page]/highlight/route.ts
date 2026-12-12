import { locatePassageOnPdfPage } from "@hilatech-ks/ai";
import { getChunks, getDocument, withTenant } from "@hilatech-ks/database";
import { AppError } from "@hilatech-ks/shared";
import { requireDemoContext } from "@/server/demo";
import { enforceRateLimit, json, rateKeyFor, route, uuidParam } from "@/server/http";
import { getServices } from "@/server/services";

export const runtime = "nodejs";

/** Where a passage sits on a page of a DEMO PDF. Same limit as page images: it opens the file. */
export const GET = route<{ id: string; page: string }>(async ({ request, params, requestId }) => {
  const ctx = await requireDemoContext(request);
  const id = uuidParam(params.id);
  const page = Number(params.page);
  if (!Number.isInteger(page) || page < 1) throw new AppError("not_found");
  const chunkId = uuidParam(new URL(request.url).searchParams.get("chunk") ?? "");
  await enforceRateLimit("demo-page-render", rateKeyFor(request), 40, 60);
  const { db, storage } = getServices();
  const { doc, chunk } = await withTenant(db, ctx.tenant.organizationId, async (tx) => ({
    doc: await getDocument(tx, ctx.tenant, id),
    chunk: (await getChunks(tx, ctx.tenant, [chunkId]))[0],
  }));
  if (!doc || doc.status !== "ready" || doc.fileType !== "pdf" || (doc.pageCount !== null && page > doc.pageCount)) throw new AppError("not_found");
  if (!chunk || chunk.documentId !== id) throw new AppError("not_found");
  return json({ page, rects: await locatePassageOnPdfPage(await storage.get(doc.storageKey), page, chunk.text) }, requestId);
});
