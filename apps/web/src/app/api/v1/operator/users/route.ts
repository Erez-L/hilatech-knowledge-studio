import { z } from "zod";
import { operatorUsers } from "@hilatech-ks/database";
import { operatorPaging, operatorQuery, operatorRoute, operatorSearch } from "@/server/operator";

export const runtime = "nodejs";

const schema = z.object({ search: operatorSearch, status: z.enum(["active", "blocked"]).optional(), ...operatorPaging });

export const GET = operatorRoute(({ request, db }) => operatorUsers(db, operatorQuery(request, schema)));
