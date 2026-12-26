import { operatorAiUsage } from "@hilatech-ks/database";
import { operatorQuery, operatorRange, operatorRoute } from "@/server/operator";

export const runtime = "nodejs";

export const GET = operatorRoute(({ request, db }) => operatorAiUsage(db, operatorQuery(request, operatorRange).days));
