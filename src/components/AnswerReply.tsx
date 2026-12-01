// T041: shows every reply kind that isn't an emergency or a personal-dosing refusal
// (those have their own displays): `answer` (AI-written items, label-pointer items, and
// not-covered items), `refusal` (comparison, other drug, backstop), `not_covered`,
// `ask_which_drug`, `try_again`, `prompt_for_question`, and `english_only`.
//
// - An AI item starts with "Summary written by AI from the label", then the answer, then
//   its section names and label date (T045's display part, folded in here by the
//   owner's decision A, 2026-11-30; constitution III).
// - A label-pointer item shows its text and a link to the section on the label page.
// - Drug headings show only when both drugs are answered.
// - "Answering about Reyvow (you typed 'Reyvo')." when an item has typed_as (FR-056).
// - The long-question notice shows above the reply when `truncated: true`.
// Wording owner-approved 2026-11-30.
import { formatLabelDate } from "@/components/EmergencyReply";
import type { AnswerItem } from "@/lib/pipeline/answer";
import type { AskReply } from "@/lib/pipeline/ask";

const DRUG_NAMES = { emgality: "Emgality", reyvow: "Reyvow" } as const;

export const AI_SUMMARY_NOTE = "Summary written by AI from the label";

/** Shown above a reply when the question was cut to 1,000 characters. */
export const TRUNCATED_NOTICE =
  "Your question was longer than 1,000 characters, so only the first 1,000 characters were used.";

/** The reply kinds this component shows. */
export type AnswerReplyKinds = Exclude<
  AskReply,
  { kind: "emergency" } | { kind: "refusal"; reason: "personal_dosing" }
>;

/** "Label section: X (label date: …)" or "Label sections: X, Y (label date: …)". */
export function sourcesLine(sections: readonly string[], labelDate: string): string {
  const word = sections.length > 1 ? "Label sections" : "Label section";
  return `${word}: ${sections.join(", ")} (label date: ${formatLabelDate(labelDate)})`;
}

function Item({ item, withHeading }: { item: AnswerItem; withHeading: boolean }) {
  const drug = DRUG_NAMES[item.drug];
  return (
    <div className="answer-item">
      {withHeading && <h2>{drug}</h2>}
      {item.typed_as !== undefined && (
        <p>
          Answering about {drug} (you typed &lsquo;{item.typed_as}&rsquo;).
        </p>
      )}
      {item.type === "ai" && (
        <>
          <p>
            <em>{AI_SUMMARY_NOTE}</em>
          </p>
          <p>{item.text}</p>
          <p>{sourcesLine(item.sections, item.label_date)}</p>
        </>
      )}
      {item.type === "label_pointer" && (
        <>
          <p>{item.text}</p>
          {item.link !== undefined && (
            <p>
              <a href={item.link}>
                Read the {item.sections[0]} section of the {drug} label
              </a>
            </p>
          )}
        </>
      )}
      {item.type === "not_covered" && <p>{item.text}</p>}
    </div>
  );
}

export default function AnswerReply({ reply }: { reply: AnswerReplyKinds }) {
  return (
    <div className="answer-reply">
      {reply.truncated === true && <p>{TRUNCATED_NOTICE}</p>}
      {reply.kind === "answer" ? (
        reply.answers.map((item) => (
          <Item key={item.drug} item={item} withHeading={reply.answers.length > 1} />
        ))
      ) : (
        <p>{reply.text}</p>
      )}
    </div>
  );
}
