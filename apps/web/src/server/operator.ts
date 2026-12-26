import "server-only";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { createOperatorDatabase, type OperatorDatabase } from "@hilatech-ks/database";
import { AppError, getConfig, log } from "@hilatech-ks/shared";
import { readTextBody } from "./body";
import { errorResponse, json } from "./http";
import { assertOperatorKey, OPERATOR_KEY_HEADER } from "./operator-key";

/**
 * The operator API (/api/v1/operator): what the company that runs this service may see and do across
 * every organization. It returns account and usage figures, never content; the database role it
 * connects with enforces that (packages/database/operator-access.sql).
 *
 * It is not part of the signed-in application. The caller is another server that presents a key, so
 * there is no session and no cookie, and the same-origin check of `route()` does not apply: a browser
 * cannot be made to send the header. HilaTech AI Assistant serves the same contract.
 */
const holder = globalThis as unknown as { __hksOperatorDb?: OperatorDatabase };

type Handler<P> = (input: { request: Request; params: P; requestId: string; db: OperatorDatabase }) => Promise<unknown>;

/** Checks the key before anything else is read, then answers JSON. A handler that returns null answers 404. */
export function operatorRoute<P = Record<string, never>>(handler: Handler<P>) {
  return async (request: Request, segment: { params: Promise<P> }): Promise<Response> => {
    const requestId = randomUUID();
    try {
      const config = getConfig();
      try {
        assertOperatorKey(request.headers.get(OPERATOR_KEY_HEADER), config.OPERATOR_KEY_SHA256);
      } catch (error) {
        if (config.OPERATOR_KEY_SHA256.length > 0) log("warn", "operator.key_refused", { requestId });
        throw error;
      }
      if (!config.OPERATOR_DATABASE_URL) throw new AppError("not_configured", "OPERATOR_DATABASE_URL is not set");
      const db = (holder.__hksOperatorDb ??= createOperatorDatabase(config.OPERATOR_DATABASE_URL));
      const data = await handler({ request, params: await segment.params, requestId, db });
      if (data === null) throw new AppError("operator_not_found", "Not found");
      return json(data, requestId);
    } catch (error) {
      return errorResponse(error, requestId);
    }
  };
}

export const operatorPaging = {
  skip: z.coerce.number().int().min(0).max(100_000).default(0),
  take: z.coerce.number().int().min(1).max(100).default(25),
};
export const operatorSearch = z.string().trim().max(100).default("");
export const operatorRange = z.object({ days: z.coerce.number().int().min(1).max(90).default(14) });

export function operatorQuery<T extends z.ZodType>(request: Request, schema: T): z.output<T> {
  const parsed = schema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!parsed.success) throw new AppError("validation", "Invalid query");
  return parsed.data;
}

export async function operatorBody<T extends z.ZodType>(request: Request, schema: T): Promise<z.output<T>> {
  let body: unknown;
  try {
    body = JSON.parse(await readTextBody(request, 1024));
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError("validation", "Invalid body");
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) throw new AppError("validation", "Invalid body");
  return parsed.data;
}
