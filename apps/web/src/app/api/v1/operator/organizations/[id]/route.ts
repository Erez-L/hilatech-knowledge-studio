import { operatorOrganization } from "@hilatech-ks/database";
import { getConfig } from "@hilatech-ks/shared";
import { operatorRoute } from "@/server/operator";

export const runtime = "nodejs";

export const GET = operatorRoute<{ id: string }>(({ params, db }) => {
  const config = getConfig();
  return operatorOrganization(db, params.id, { inputTokens: config.BUDGET_DAILY_INPUT_TOKENS, outputTokens: config.BUDGET_DAILY_OUTPUT_TOKENS });
});
