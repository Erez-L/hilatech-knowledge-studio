import { z } from "zod";
import { operatorSetContactRequest } from "@hilatech-ks/database";
import { operatorBody, operatorRoute } from "@/server/operator";

export const runtime = "nodejs";

const schema = z.strictObject({ status: z.enum(["new", "handled"]) });

export const PUT = operatorRoute<{ id: string }>(async ({ request, params, requestId, db }) =>
  operatorSetContactRequest(db, params.id, (await operatorBody(request, schema)).status, requestId),
);
