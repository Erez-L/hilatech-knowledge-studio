import { z } from "zod";
import { operatorSetBlocked } from "@hilatech-ks/database";
import { operatorBody, operatorRoute } from "@/server/operator";

export const runtime = "nodejs";

const schema = z.strictObject({ blocked: z.boolean() });

export const PUT = operatorRoute<{ id: string }>(async ({ request, params, requestId, db }) =>
  operatorSetBlocked(db, params.id, (await operatorBody(request, schema)).blocked, requestId),
);
