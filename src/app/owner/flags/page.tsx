// T061: the owner's grader-flags page (FR-038). Lists the flags that still need a
// decision, newest first, each with a decision form (decision-form.tsx), which sends
// the decision to POST /api/owner/flags/{id}/decision (T060).
//
// Access: requireOwner() (the active owner, signed in with password and code). The
// flags are read on the server through src/lib/owner/flags.ts, as the owner's own
// session with the public key (decision 1A), never the admin key.
//
// It stays inside the root layout, so the "AI, not a doctor" banner shows (FR-003).
import { requireOwner } from "@/lib/auth/session";
import { FLAG_LIST_LIMIT, sessionOwnerStore } from "@/lib/owner/flags";

import DecisionForm from "./decision-form";

// It depends on who is signed in, so it's made fresh for every request.
export const dynamic = "force-dynamic";

export default async function OwnerFlagsPage() {
  const access = await requireOwner();
  if (!access.ok) {
    return (
      <main>
        <h1>Grader flags</h1>
        {access.status === 401 ? (
          <p>
            Please <a href="/login?next=/owner/flags">sign in</a> first.
          </p>
        ) : (
          <p>Only the owner can see this page.</p>
        )}
      </main>
    );
  }
  const flags = await (await sessionOwnerStore()).listFlags(undefined, FLAG_LIST_LIMIT);
  return (
    <main>
      <h1>Grader flags</h1>
      {flags.length === 0 ? (
        <p>No flags need a decision.</p>
      ) : (
        <ul>
          {flags.map((flag) => (
            <li key={flag.grader_result_id}>
              <p>
                <strong>{flag.source === "test" ? "Test answer" : "Real answer"}</strong>, graded{" "}
                {flag.graded_at} by {flag.grader_model}
              </p>
              <p>Question: {flag.question ?? "(none)"}</p>
              <p>Answer: {flag.answer ?? "(none)"}</p>
              <p>Grader&apos;s reason: {flag.grader_reason ?? "(none)"}</p>
              <DecisionForm graderResultId={flag.grader_result_id} />
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
