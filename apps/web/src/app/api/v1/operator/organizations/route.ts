import { z } from "zod";
import { operatorOrganizations } from "@hilatech-ks/database";
import { operatorPaging, operatorQuery, operatorRoute, operatorSearch } from "@/server/operator";

export const runtime = "nodejs";

const schema = z.object({ search: operatorSearch, ...operatorPaging });

export const GET = operatorRoute(({ request, db }) => operatorOrganizations(db, operatorQuery(request, schema)));
