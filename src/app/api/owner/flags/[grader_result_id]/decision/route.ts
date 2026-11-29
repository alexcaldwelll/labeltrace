// T060: POST /api/owner/flags/{grader_result_id}/decision (contracts/api.md). The logic
// is in src/lib/owner/flags.ts.
import { decisionResponse, realOwnerDeps } from "@/lib/owner/flags";

export async function POST(
  request: Request,
  context: { params: Promise<{ grader_result_id: string }> },
): Promise<Response> {
  const { grader_result_id } = await context.params;
  return decisionResponse(request, grader_result_id, realOwnerDeps());
}
