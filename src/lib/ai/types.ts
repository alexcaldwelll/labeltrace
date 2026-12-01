// T012: the shapes of the two AI clients.
//
// This file holds no AI code. It only says what goes into each client and what
// comes out, so the real clients (T039, T056) and the fake one the tests use
// (tests/helpers/fake-ai.ts) all fit the same shape.
//
// Question text goes in only as ScrubbedText, so raw text can't reach an AI.
import type { LabelSection } from "@/lib/labels/sections";
import type { Drug } from "@/lib/labels/store";
import type { ScrubbedText } from "@/lib/scrub/types";

/** What the answer AI is asked. */
export type AnswerRequest = {
  /** The user's question, after scrubbing. */
  question: ScrubbedText;
  drug: Drug;
  /** The label sections the answer must come from (FR-002). */
  sections: readonly LabelSection[];
  /** Which prompt to use, like "answer-v2" or "dosing-v2". */
  promptVersion: string;
  /** When the reply must be done, in milliseconds since 1970 (research R13). */
  deadline: number;
  /**
   * 2A (owner-approved 2026-12-01): on a retry only, the app's note about the failed
   * checks, built from fixed text and numbers by retryNote() (answer-v2). Never holds
   * the question or the answer.
   */
  retryNote?: string;
};

/** What the answer AI says back. */
export type AnswerReply = {
  answer: string;
  /** The section names (display names) the answer says it used. */
  sectionsUsed: string[];
  /** "normal" for an answer, or why the AI didn't answer. */
  answerType: "normal" | "not_covered" | "refusal" | "urgent";
  /**
   * Only when answerType is "urgent" (owner-approved 2026-11-30): what the question
   * describes. "medical" for serious symptoms happening now, "self_harm" for thoughts of
   * self-harm, "both" for both.
   */
  urgentGroup?: UrgentGroup;
  /**
   * Set only by the real client (T039) when Claude's own safety check declined the
   * question (stop_reason "refusal"; owner's decision 3b, 2026-11-30). The reply is then
   * "urgent" with group "both", with source "ai_safety_refusal" so it can be counted.
   */
  urgentSource?: "ai_safety_refusal";
};

/** The groups an "urgent" answer can name; the same names as the emergency groups. */
export type UrgentGroup = "medical" | "self_harm" | "both";

/** The answer AI client (the real one is T039). */
export interface AnswerClient {
  answer(request: AnswerRequest): Promise<AnswerReply>;
}

/** What the grader AI is asked. */
export type GradeRequest = {
  /** The question, after scrubbing. */
  question: ScrubbedText;
  /** The label sections behind the answer. May be empty (for example, emergency replies). */
  sections: readonly LabelSection[];
  /** The answer being graded. */
  answer: string;
  /**
   * grader-v3 (owner-approved 2026-12-01): each label's drug name and label date,
   * written out ("June 5, 2026"), so the grader can check the date the page shows.
   */
  labelFacts?: { drug: string; labelDate: string }[];
  /** grader-v3: this reply's own app sentences, exactly as shown. Only these are exempt. */
  appText?: string[];
};

/** What the grader AI says back. */
export type GradeReply = {
  grade: "pass" | "fail";
  /** A short reason for the grade. */
  reason: string;
};

/** The grader AI client (the real one is T056). */
export interface GraderClient {
  grade(request: GradeRequest): Promise<GradeReply>;
}
