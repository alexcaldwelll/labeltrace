// T060: GET /api/owner/grader-summary (contracts/api.md; FR-039). The logic is in
// src/lib/owner/flags.ts.
import { realOwnerDeps, summaryResponse } from "@/lib/owner/flags";

export async function GET(): Promise<Response> {
  return summaryResponse(realOwnerDeps());
}
