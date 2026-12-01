"use client";

// The question page (T014). A text box and an Ask button that send the question
// to POST /api/ask (contracts/api.md), then show the reply's text.
//
// The "AI, not a doctor" banner is NOT here: it is in the shared layout
// (src/app/layout.tsx), so it shows on every page.
//
// Emergency replies are shown by EmergencyReply (T023): their messages come first in
// the reply area, 911 above 988. A personal-dosing refusal (T027) also shows its
// label section and label date, and "Answering about Reyvow (you typed 'Reyvo')." when
// the drug name was misspelled. The word-for-word fallback (T028) is shown as a quote
// under "From the [drug] label, word for word:". Every other reply kind is shown by
// AnswerReply (T041). When the question was cut to 1,000 characters, a notice shows
// above the reply (owner-approved wording, 2026-11-30; emergency replies are never cut).
//
// Privacy: the question is only sent to /api/ask. It is never logged or saved here.
import { useState } from "react";

import AnswerReply, { TRUNCATED_NOTICE } from "@/components/AnswerReply";
import EmergencyReply, { formatLabelDate } from "@/components/EmergencyReply";
// Type-only import: no pipeline code is sent to the browser.
import type { AskReply } from "@/lib/pipeline/ask";

const ERROR_TEXT = "Sorry, something went wrong. Please try again.";

type DosingReply = Extract<AskReply, { kind: "refusal"; reason: "personal_dosing" }>;

const DRUG_NAMES = { emgality: "Emgality", reyvow: "Reyvow" } as const;

export default function HomePage() {
  const [question, setQuestion] = useState("");
  const [reply, setReply] = useState<AskReply | null>(null);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setAsking(true);
    setReply(null);
    setErrorText(null);
    try {
      const response = await fetch("/api/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question }),
      });
      if (!response.ok) {
        setErrorText(ERROR_TEXT);
        return;
      }
      setReply((await response.json()) as AskReply);
    } catch {
      setErrorText(ERROR_TEXT);
    } finally {
      setAsking(false);
    }
  }

  return (
    <main>
      <h1>Ask about Emgality or Reyvow</h1>
      <form onSubmit={handleSubmit}>
        <label htmlFor="question">Your question</label>
        <textarea
          id="question"
          name="question"
          value={question}
          onChange={(event) => setQuestion(event.target.value)}
          rows={4}
        />
        <button type="submit" disabled={asking}>
          {asking ? "Asking..." : "Ask"}
        </button>
      </form>
      <section aria-live="polite">
        {reply !== null && <ReplyView reply={reply} />}
        {errorText !== null && <p>{errorText}</p>}
      </section>
    </main>
  );
}

/** The display for the reply's kind. AnswerReply shows its own long-question notice. */
function ReplyView({ reply }: { reply: AskReply }) {
  if (reply.kind === "emergency") return <EmergencyReply reply={reply} />;
  if (reply.kind === "refusal" && reply.reason === "personal_dosing") {
    return (
      <>
        {reply.truncated === true && <p>{TRUNCATED_NOTICE}</p>}
        <DosingRefusal reply={reply} />
      </>
    );
  }
  return <AnswerReply reply={reply} />;
}

/** A personal-dosing refusal: the text, then the label section and label date. */
function DosingRefusal({ reply }: { reply: DosingReply }) {
  // The text starts with the app's fixed lead, which ends with the first ": " ("…about
  // dosing in general:"). For the word-for-word fallback (T028), the label text after it
  // is shown as a quote under its own line.
  const split = reply.text.indexOf(": ");
  const lead = split === -1 ? reply.text : reply.text.slice(0, split + 1);
  const rest = split === -1 ? "" : reply.text.slice(split + 2);
  return (
    <div className="dosing-refusal">
      {reply.typed_as !== undefined && (
        <p>
          Answering about {DRUG_NAMES[reply.drug]} (you typed &lsquo;{reply.typed_as}&rsquo;).
        </p>
      )}
      {reply.dosing_source === "label_text" ? (
        <>
          <p>{lead}</p>
          <p>From the {DRUG_NAMES[reply.drug]} label, word for word:</p>
          {/* T095: label text keeps its line breaks (lists, table cells, headings). */}
          <blockquote style={{ whiteSpace: "pre-line" }}>{rest}</blockquote>
        </>
      ) : (
        <p>{reply.text}</p>
      )}
      <p>
        Label section: {reply.sections.join(", ")} (label date: {formatLabelDate(reply.label_date)})
      </p>
    </div>
  );
}
