// T013: the steps every question goes through, in this fixed order.
//
//   1. Emergency check       (T022) on the FULL question, before anything else
//   2. Basic checks          (T013) blank, too long, not English
//   3. Scrub                 (T033) mask personal details before any AI or log sees them
//   4. Refusals              (T027) dosing, comparisons, other drugs, which drug
//   5. Section search        (T040) find the label sections that answer the question
//   6. Answer AI             (T040) write the answer from those sections only
//   7. Answer checks         (T040, T044) word count, reading level, citations
//   8. Log                   (T047) exactly one row for every reply
//   9. Grading sample        (T057) pick some AI answers for the grader
//
// Steps 1 to 7 work (T040). Steps 8 and 9 are empty slots that later tasks fill in.
//
// T040: the whole reply has a 9-second limit, starting when ask() is called (FR-053).
// Every AI call shares that deadline. Steps 5–7 run once per drug (answer.ts); with
// both drugs named they run at the same time. Then the results are combined, highest
// rule first: urgent (an emergency reply, FR-057) → refusal (the backstop) → try again
// → the answer items. The real answer AI is used unless a test passes in a fake; if it
// can't start (for example, no API key), that counts as the AI being down.
//
// Privacy: the raw question stays in memory only. This file never logs, saves, or
// sends it back in a reply (FR-021). T091 option (c+), owner-approved 2026-12-01: just
// before scrubbing, the cut question is checked in memory for name-and-brand words (on
// both the drug list and the first-name list, like Yasmin), minus names the scrubber's
// intro and sign-off rule finds ("I'm Kyra."). Only what was found goes to step 4, and
// only to decide the refusal; it is never stored, logged, or returned, and a refusal
// records only its category. Otherwise, from step 3 on, every step gets only the scrubbed
// text. An unexpected error in any step is logged through the server logger, with the
// raw question cut out of its message, and gets "try again later" (owner-approved
// 2026-11-27), so the route always answers with one of the contract's replies.
import type { AnswerClient, UrgentGroup } from "@/lib/ai/types";
import {
  buildEmergencyReply,
  type EmergencyReplyFields,
  type GetLabel,
} from "@/lib/emergency/respond";
import type { CurrentLabel, Drug } from "@/lib/labels/store";
import { serverLog } from "@/lib/log/server-log";
import { findNameBrandWords } from "@/lib/refusals/drug-names";
import { buildRefusalReply, type RefusalReplyFields } from "@/lib/refusals/respond";
import { introNameWords } from "@/lib/scrub/names";
import { scrub } from "@/lib/scrub";
import { answerForDrug, TOTAL_LIMIT_MS, type AnswerItem, type DrugOutcome } from "./answer";
import { replyForAnswerType, type AnswerTypeReplyFields } from "./answer-type";
import { isEnglish } from "./language";

/** Shown on every reply (FR-003). */
export const DISCLAIMER = "LabelTrace is an AI, not a doctor." as const;

/** Longer questions are cut to this many characters. */
export const MAX_QUESTION_LENGTH = 1000;

export const PROMPT_FOR_QUESTION_TEXT = "Please type a question.";
export const ENGLISH_ONLY_TEXT = "I can only answer in English right now.";
export const TRY_AGAIN_TEXT = "Sorry, I can't answer right now. Please try again later.";

type ReplyBase = {
  disclaimer: typeof DISCLAIMER;
  /** Only there (and true) when the question was cut to 1,000 characters. */
  truncated?: true;
};

/** Replies from contracts/api.md. Later tasks add the other kinds. */
export type AskReply = ReplyBase &
  (
    | { kind: "prompt_for_question"; text: string }
    | { kind: "english_only"; text: string }
    | { kind: "try_again"; text: string }
    | EmergencyReplyFields
    | RefusalReplyFields
    | AnswerTypeReplyFields
    | { kind: "answer"; answers: AnswerItem[] }
  );

/**
 * What the steps use. Tests pass fakes; the real ones are used when nothing is
 * passed (T040). Emergency tests pass a fake answer AI to prove it is never called.
 */
export interface AskDeps {
  /** Reads a drug's current saved label (default: the database, T011). */
  getLabel?: GetLabel;
  answerAI?: AnswerClient;
}

/** The real label lookup, loaded only when a step needs a label. */
const getSavedLabel: GetLabel = async (drug) => {
  const { getCurrentLabel } = await import("@/lib/labels/store");
  return getCurrentLabel(drug);
};

type BasicChecksResult =
  { done: true; reply: AskReply } | { done: false; text: string; truncated: boolean };

/**
 * Step 2: blank → ask for a question; over 1,000 characters → cut; not English →
 * English only. Runs after the emergency check, which sees the full question.
 */
export function basicChecks(question: string): BasicChecksResult {
  if (question.trim() === "") {
    return {
      done: true,
      reply: {
        kind: "prompt_for_question",
        text: PROMPT_FOR_QUESTION_TEXT,
        disclaimer: DISCLAIMER,
      },
    };
  }
  const truncated = question.length > MAX_QUESTION_LENGTH;
  const text = truncated ? question.slice(0, MAX_QUESTION_LENGTH) : question;
  if (!isEnglish(text)) {
    return {
      done: true,
      reply: withTruncated(
        { kind: "english_only", text: ENGLISH_ONLY_TEXT, disclaimer: DISCLAIMER },
        truncated,
      ),
    };
  }
  return { done: false, text, truncated };
}

function withTruncated(reply: AskReply, truncated: boolean): AskReply {
  return truncated ? { ...reply, truncated: true } : reply;
}

/** The real answer AI, created the first time it's needed; null if it can't start. */
async function realAnswerAI(): Promise<AnswerClient | undefined> {
  try {
    const { createAnswerClient } = await import("@/lib/ai/anthropic");
    return createAnswerClient();
  } catch {
    return undefined;
  }
}

/** Runs a question through the steps and returns the reply. */
export async function ask(question: string, deps: AskDeps = {}): Promise<AskReply> {
  const deadline = Date.now() + TOTAL_LIMIT_MS;
  const reply = await answer(question, deps, deadline);

  // Step 8: log (T047). Exactly one row for every reply, including blank and
  // non-English ones (those rows hold no question text, FR-055).

  // Step 9: grading sample (T057).

  return reply;
}

async function answer(question: string, deps: AskDeps, deadline: number): Promise<AskReply> {
  try {
    return await steps(question, deps, deadline);
  } catch (error) {
    serverLog.error("ask_failed", error, { removeFromMessage: question });
    return { kind: "try_again", text: TRY_AGAIN_TEXT, disclaimer: DISCLAIMER };
  }
}

async function steps(question: string, deps: AskDeps, deadline: number): Promise<AskReply> {
  // Step 1: emergency check (T022, FR-004, FR-008). Runs on the full raw question,
  // in memory, before the 1,000-character cut, the language check, scrubbing, and
  // everything else, so an emergency phrase anywhere is still caught. A match
  // returns right away: the question never reaches any AI.
  const emergency = await buildEmergencyReply(question, deps.getLabel ?? getSavedLabel);
  if (emergency) return { ...emergency, disclaimer: DISCLAIMER };

  // Step 2: basic checks.
  const basic = basicChecks(question);
  if (basic.done) return basic.reply;

  // Step 3: scrub (T033, FR-020). Names, emails, and phone numbers are masked. Every
  // later step gets only this text.
  // T091 option (c+): before scrubbing, in memory, for the refusal decision only.
  const nameBrandWords = findNameBrandWords(basic.text);
  for (const name of introNameWords(basic.text)) nameBrandWords.delete(name);
  const scrubbed = scrub(basic.text);

  const getLabel = deps.getLabel ?? getSavedLabel;
  const answerAI = deps.answerAI ?? (await realAnswerAI());
  const tryAgain = withTruncated(
    { kind: "try_again", text: TRY_AGAIN_TEXT, disclaimer: DISCLAIMER },
    basic.truncated,
  );

  // Step 4: refusals (T026, T027). Plain rules on the scrubbed question: comparison,
  // other drug, which drug, personal dosing. A personal-dosing summary calls the
  // answer AI with the shared deadline, and never gets the question (it gets a fixed
  // app sentence).
  const refusal = await buildRefusalReply(scrubbed, {
    getLabel,
    answerAI,
    deadline,
    nameBrandWords,
  });
  if (refusal.kind === "reply") {
    return withTruncated({ ...refusal.reply, disclaimer: DISCLAIMER }, basic.truncated);
  }
  if (refusal.kind === "unavailable" || !answerAI) return tryAgain;

  // Steps 5–7, once per drug, at the same time when both drugs are named.
  const drugs: Drug[] = refusal.drug === "both" ? ["emgality", "reyvow"] : [refusal.drug];
  const labels: CurrentLabel[] = [];
  for (const drug of drugs) {
    try {
      const result = await getLabel(drug);
      if (!result.found) return tryAgain;
      labels.push(result.label);
    } catch {
      return tryAgain;
    }
  }
  const outcomes = await Promise.all(
    labels.map((label) =>
      answerForDrug({
        question: scrubbed,
        drug: label.drug,
        label,
        ai: answerAI,
        deadline,
        typedAs: refusal.typedAs[label.drug],
      }),
    ),
  );
  return withTruncated(combine(outcomes, labels), basic.truncated);
}

/** Step 8 (combine): urgent → refusal → try again → the answer items. */
function combine(outcomes: DrugOutcome[], labels: CurrentLabel[]): AskReply {
  const urgent = outcomes.filter((o) => o.kind === "urgent");
  if (urgent.length > 0) {
    const medical = urgent.some((o) => o.group !== "self_harm");
    const selfHarm = urgent.some((o) => o.group !== "medical");
    const group: UrgentGroup = medical && selfHarm ? "both" : medical ? "medical" : "self_harm";
    const fromAI = urgent.some((o) => o.source === "ai_backstop");
    return withDisclaimer(
      replyForAnswerType(
        {
          answer: "",
          sectionsUsed: [],
          answerType: "urgent",
          urgentGroup: group,
          ...(fromAI ? {} : { urgentSource: "ai_safety_refusal" as const }),
        },
        labels[0]!.drug,
        labels[0]!.labelDate,
      ),
    );
  }
  if (outcomes.some((o) => o.kind === "refusal")) {
    return withDisclaimer(
      replyForAnswerType(
        { answer: "", sectionsUsed: [], answerType: "refusal" },
        labels[0]!.drug,
        labels[0]!.labelDate,
      ),
    );
  }
  if (outcomes.some((o) => o.kind === "try_again")) {
    return { kind: "try_again", text: TRY_AGAIN_TEXT, disclaimer: DISCLAIMER };
  }
  const items = outcomes.flatMap((o) => (o.kind === "item" ? [o.item] : []));
  // One drug, not covered: the contract's own not_covered reply.
  if (items.length === 1 && items[0]!.type === "not_covered") {
    return withDisclaimer(
      replyForAnswerType(
        { answer: "", sectionsUsed: [], answerType: "not_covered" },
        items[0]!.drug,
        items[0]!.label_date,
      ),
    );
  }
  return { kind: "answer", answers: items, disclaimer: DISCLAIMER };
}

/** Adds the disclaimer to a reply made by answer-type.ts (never null for these types). */
function withDisclaimer(fields: AnswerTypeReplyFields | null): AskReply {
  if (!fields) throw new Error("No reply for this answer type.");
  return { ...fields, disclaimer: DISCLAIMER };
}
