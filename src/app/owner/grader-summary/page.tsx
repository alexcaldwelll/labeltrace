// T061: the owner's grader summary page (FR-039): how often the owner disagrees with
// the grader (shown during each risk review), the counts by month, and the real
// answers the grader gave up on after 5 tries (grading_gave_up).
//
// Access: requireOwner() (the active owner, signed in with password and code). The
// data is read on the server through src/lib/owner/flags.ts, as the owner's own
// session with the public key (decision 1A), never the admin key.
//
// It stays inside the root layout, so the "AI, not a doctor" banner shows (FR-003).
import { requireOwner } from "@/lib/auth/session";
import { GAVE_UP_LIMIT, sessionOwnerStore, summarize } from "@/lib/owner/flags";

// It depends on who is signed in, so it's made fresh for every request.
export const dynamic = "force-dynamic";

/** The rate as a percentage with one decimal, like "15.0%". */
function percent(rate: number): string {
  return `${(rate * 100).toFixed(1)}%`;
}

export default async function GraderSummaryPage() {
  const access = await requireOwner();
  if (!access.ok) {
    return (
      <main>
        <h1>Grader summary</h1>
        {access.status === 401 ? (
          <p>
            Please <a href="/login?next=/owner/grader-summary">sign in</a> first.
          </p>
        ) : (
          <p>Only the owner can see this page.</p>
        )}
      </main>
    );
  }
  const store = await sessionOwnerStore();
  const summary = summarize(await store.decisions());
  const gaveUp = await store.gaveUp(GAVE_UP_LIMIT);
  return (
    <main>
      <h1>Grader summary</h1>
      <p>
        Disagreement rate: <strong>{percent(summary.disagreement_rate)}</strong> (
        {summary.disagreements} of {summary.total_decisions} decisions)
      </p>
      {summary.by_month.length > 0 && (
        <table>
          <thead>
            <tr>
              <th>Month</th>
              <th>Decisions</th>
              <th>Disagreements</th>
            </tr>
          </thead>
          <tbody>
            {summary.by_month.map((month) => (
              <tr key={month.month}>
                <td>{month.month}</td>
                <td>{month.decisions}</td>
                <td>{month.disagreements}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <h2>Answers the grader gave up on</h2>
      {gaveUp.length === 0 ? (
        <p>None</p>
      ) : (
        <ul>
          {gaveUp.map((entry) => (
            <li key={entry.id}>
              {entry.created_at} ({entry.answer_type}): {entry.scrubbed_question ?? "(no question)"}
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
