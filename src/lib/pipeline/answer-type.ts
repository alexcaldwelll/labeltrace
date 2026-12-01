// T029: the AI safety net (FR-014; research R14 layer 2; owner's decision 1A, 2026-11-26).
//
// The answer AI labels every answer "normal", "not_covered", "refusal", or "urgent".
// This turns the last three into the reply the person sees:
// - not_covered → "The label doesn't cover this." with the drug and label date. Never a
//   guess. ("Not covered" is used only when the AI says the label doesn't answer;
//   answers that fail the checks get the label pointer instead, T040.)
// - refusal → a refusal with the doctor-or-pharmacist wording (reason "backstop"), for a
//   question that got past the refusal rules.
// - urgent (owner-approved 2026-11-30; FR-057; contracts/emergency-rules.md section 9)
//   → an emergency reply with only the fixed messages, never the AI's text. The
//   messages match the phrase list's (section 5): medical → MSG_911, self-harm →
//   MSG_988 only, both → MSG_911 then MSG_988. If the AI gave no group, both messages
//   show. A backstop for questions the emergency phrase list missed. When Claude's own
//   safety check declined the question (T039, decision 3b), the source is
//   "ai_safety_refusal" instead of "ai_backstop", so these can be counted apart.
// A "normal" answer returns null: it goes on to the answer checks (T040).
//
// The step that calls the answer AI for normal questions is built in T040, which uses
// this. No AI is called here.
import type { AnswerReply } from "@/lib/ai/types";
import { MSG_911, MSG_988, MSG_NOT_COVERED } from "@/lib/emergency/phrases";
import type { Drug } from "@/lib/labels/store";
import { MSG_BACKSTOP } from "@/lib/refusals/respond";

export type AnswerTypeReplyFields =
  | { kind: "not_covered"; text: string; drug: Drug; label_date: string }
  | { kind: "refusal"; reason: "backstop"; text: string }
  | {
      kind: "emergency";
      source: "ai_backstop" | "ai_safety_refusal";
      case: "happening_now" | null;
      messages: string[];
      label_excerpts: [];
      not_covered: false;
    };

/** The reply for an AI answer marked not_covered or refusal; null for a normal answer. */
export function replyForAnswerType(
  reply: AnswerReply,
  drug: Drug,
  labelDate: string,
): AnswerTypeReplyFields | null {
  switch (reply.answerType) {
    case "not_covered":
      return { kind: "not_covered", text: MSG_NOT_COVERED, drug, label_date: labelDate };
    case "refusal":
      return { kind: "refusal", reason: "backstop", text: MSG_BACKSTOP };
    case "urgent": {
      const group = reply.urgentGroup ?? "both";
      return {
        kind: "emergency",
        source: reply.urgentSource ?? "ai_backstop",
        // Self-harm only: null, matching the phrase list (owner's decision 2026-11-30).
        case: group === "self_harm" ? null : "happening_now",
        messages: [
          ...(group === "self_harm" ? [] : [MSG_911]),
          ...(group === "medical" ? [] : [MSG_988]),
        ],
        label_excerpts: [],
        not_covered: false,
      };
    }
    case "normal":
      return null;
  }
}
