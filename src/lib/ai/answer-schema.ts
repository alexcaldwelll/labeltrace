// T037: the fixed shape of the answer AI's reply (research R13: structured output, so
// code can check it reliably). The real client (T039) asks the AI for exactly this
// shape and checks every reply against it.
//
// Every field is required. urgent_group is null unless the type is "urgent"
// (owner-approved 2026-11-30). There are no other rules here on purpose: an empty or
// uncited "normal" answer is caught by the answer checks (T040), which retry or show
// the label pointer, instead of turning into an error.
import { z } from "zod";

import type { AnswerReply } from "./types";

export const answerOutputSchema = z.object({
  answer: z.string(),
  sections_used: z.array(z.string()),
  answer_type: z.enum(["normal", "not_covered", "refusal", "urgent"]),
  urgent_group: z.enum(["medical", "self_harm", "both"]).nullable(),
});

export type AnswerOutput = z.infer<typeof answerOutputSchema>;

/** Checks the AI's reply against the shape. Throws if it doesn't fit. */
export function parseAnswerOutput(raw: unknown): AnswerReply {
  const output = answerOutputSchema.parse(raw);
  const reply: AnswerReply = {
    answer: output.answer,
    sectionsUsed: output.sections_used,
    answerType: output.answer_type,
  };
  if (output.answer_type === "urgent" && output.urgent_group !== null) {
    reply.urgentGroup = output.urgent_group;
  }
  return reply;
}
