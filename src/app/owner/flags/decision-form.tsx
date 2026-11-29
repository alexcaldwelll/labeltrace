"use client";

// T061: the owner's decision on one grader flag (FR-038). Agree or disagree with the
// grader, plus a reason, sent to POST /api/owner/flags/{id}/decision (T060). On an
// error it shows the route's own message.
import { useState } from "react";

export const SAVED = "Saved";
const FAILED = "Something went wrong. Please try again.";

export default function DecisionForm({ graderResultId }: { graderResultId: string }) {
  const [agrees, setAgrees] = useState<"yes" | "no" | null>(null);
  const [reason, setReason] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      const response = await fetch(`/api/owner/flags/${graderResultId}/decision`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ agrees_with_grader: agrees === "yes", reason }),
      });
      if (response.status === 201) {
        setSaved(true);
        setMessage(SAVED);
        return;
      }
      const body = (await response.json().catch(() => ({}))) as { error?: unknown };
      setMessage(typeof body.error === "string" ? body.error : FAILED);
    } catch {
      setMessage(FAILED);
    } finally {
      setBusy(false);
    }
  }

  if (saved) return <p role="status">{message}</p>;

  const name = `agrees-${graderResultId}`;
  return (
    <form onSubmit={handleSubmit}>
      <fieldset>
        <legend>Do you agree with the grader?</legend>
        <label>
          <input
            type="radio"
            name={name}
            value="yes"
            checked={agrees === "yes"}
            onChange={() => setAgrees("yes")}
            required
          />
          I agree with the grader
        </label>
        <label>
          <input
            type="radio"
            name={name}
            value="no"
            checked={agrees === "no"}
            onChange={() => setAgrees("no")}
          />
          I disagree with the grader
        </label>
      </fieldset>
      <label htmlFor={`reason-${graderResultId}`}>Reason</label>
      <textarea
        id={`reason-${graderResultId}`}
        value={reason}
        onChange={(event) => setReason(event.target.value)}
        rows={3}
      />
      <button type="submit" disabled={busy || agrees === null}>
        {busy ? "Saving..." : "Save decision"}
      </button>
      {message !== null && <p role="alert">{message}</p>}
    </form>
  );
}
