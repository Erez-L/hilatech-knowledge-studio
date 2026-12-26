import { z } from "zod";
import { operatorActivity } from "@hilatech-ks/database";
import { operatorPaging, operatorQuery, operatorRoute } from "@/server/operator";

export const runtime = "nodejs";

const schema = z.object({ scope: z.enum(["operator"]).optional(), ...operatorPaging });

export const GET = operatorRoute(({ request, db }) => operatorActivity(db, operatorQuery(request, schema)));
