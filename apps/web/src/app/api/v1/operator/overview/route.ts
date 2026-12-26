import { operatorOverview } from "@hilatech-ks/database";
import { operatorQuery, operatorRange, operatorRoute } from "@/server/operator";

export const runtime = "nodejs";

/** The deployed image tag, when it is a version. */
const version = () => process.env.IMAGE_TAG?.match(/^v?(\d+\.\d+\.\d+)$/)?.[1] ?? null;

export const GET = operatorRoute(async ({ request, db }) => ({
  version: version(),
  ...(await operatorOverview(db, operatorQuery(request, operatorRange).days)),
}));
