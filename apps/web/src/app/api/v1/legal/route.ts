import { json, route } from "@/server/http";
import { getLegal } from "@/server/legal";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Whether the terms and the privacy policy are on. For pages that are built ahead of time and cannot read the setting. */
export const GET = route(async ({ requestId }) => json({ version: getLegal()?.version ?? null }, requestId));
