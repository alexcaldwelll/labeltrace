// T060: GET /api/owner/flags (contracts/api.md). The logic is in src/lib/owner/flags.ts.
import { listFlagsResponse, realOwnerDeps } from "@/lib/owner/flags";

export async function GET(request: Request): Promise<Response> {
  return listFlagsResponse(request, realOwnerDeps());
}
