import { z } from "zod";
import { operatorContactRequests } from "@hilatech-ks/database";
import { operatorPaging, operatorQuery, operatorRoute } from "@/server/operator";

export const runtime = "nodejs";

const schema = z.object({ status: z.enum(["new", "handled", "all"]).default("new"), ...operatorPaging });

export const GET = operatorRoute(({ request, db }) => operatorContactRequests(db, operatorQuery(request, schema)));
