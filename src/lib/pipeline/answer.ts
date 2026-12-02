// T040: the normal answer for one drug (research R13; FR-015–FR-018, FR-052, FR-053,
// FR-057). Steps 5–7 of the pipeline, for one drug:
//   5. Section search (T036) over the drug's saved label.
//   6. Answer AI (answer-v2), with the shared 9-second deadline. With no section found,
//      the AI is still called with no sections, so the urgent check runs (owner,
//      2026-11-30).
//   7. Answer checks: 120 words or fewer, reading grade 9 or lower, and every cited
//      section exists in the saved label, with at least one cited (T044's check, folded
//      in here by the owner's decision 1, 2026-11-30), and the answer doesn't name the
//      other drug (proposal 6, owner-approved 2026-12-01). On a fail, one retry, only if at
//      least 3 seconds are left. The retry adds the app's note about the failed checks
//      (2A, owner-approved 2026-12-01; research R13): fixed text and numbers only.
// What one try can lead to:
// - urgent (any try) → the whole reply becomes an emergency reply (ask.ts).
// - refusal → the backstop refusal for the whole reply (decision 4).
// - not_covered, or normal with no section found → "The label doesn't cover this."
// - normal, passes the checks → an AI answer item.
// - normal, fails, and no retry is possible → the label pointer (never "not covered").
// - The FIRST call times out or the AI is down → try_again. A retry that times out or
//   fails → the label pointer.
import { formatLabelDate } from "@/components/EmergencyReply";
import type { AnswerClient, AnswerReply, UrgentGroup } from "@/lib/ai/types";
import { passesReadingLevel, readingGrade } from "@/lib/checks/reading-level";
import { countWords, passesWordCount } from "@/lib/checks/word-count";
import { MSG_NOT_COVERED } from "@/lib/emergency/phrases";
import { findSections } from "@/lib/labels/retrieve";
import type { LabelSection } from "@/lib/labels/sections";
import type { CurrentLabel, Drug } from "@/lib/labels/store";
import { ANSWER_PROMPT_VERSION, retryNote, type FailedChecks } from "@/lib/prompts/answer-v2";
import type { ScrubbedText } from "@/lib/scrub/types";

/** The whole reply must be sent within this time (FR-053). */
export const TOTAL_LIMIT_MS = 9000;
/** A retry starts only if at least this much time is left (FR-053). */
export const RETRY_MIN_MS = 3000;
/** Kept back from each AI call for building the reply and saving the log (R13). */
export const CALL_RESERVE_MS = 500;

/**
 * The label pointer's text (FR-052; owner's wording, 2026-11-30). The date is written
 * out ("June 5, 2026"), the same way answers show it (owner-approved 2026-12-01).
 */
export function pointerText(sectionName: string, labelDate: string): string {
  return `I couldn't put this into plain language reliably. The ${sectionName} section of the label (dated ${formatLabelDate(labelDate)}) may answer this.`;
}

/** One drug's item in an `answer` reply (contracts/api.md). */
export type AnswerItem = {
  drug: Drug;
  type: "ai" | "label_pointer" | "not_covered";
  text: string;
  sections: string[];
  label_date: string;
  link?: string;
  typed_as?: string;
};

export type DrugOutcome =
  | { kind: "item"; item: AnswerItem }
  | { kind: "urgent"; group: UrgentGroup; source: "ai_backstop" | "ai_safety_refusal" }
  | { kind: "refusal" }
  | { kind: "try_again" };

export type DrugAnswerInput = {
  question: ScrubbedText;
  drug: Drug;
  label: CurrentLabel;
  ai: AnswerClient;
  /** When the whole reply must be done, in milliseconds since 1970. */
  deadline: number;
  typedAs?: string;
};

class CallTimedOut extends Error {}

/** Runs one AI call, but gives up at the deadline minus the reserve, whatever the client does. */
async function callWithDeadline(
  ai: AnswerClient,
  input: DrugAnswerInput,
  sections: readonly LabelSection[],
  note?: string,
): Promise<AnswerReply> {
  const timeLeft = input.deadline - Date.now() - CALL_RESERVE_MS;
  if (timeLeft <= 0) throw new CallTimedOut();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new CallTimedOut()), timeLeft);
  });
  try {
    return await Promise.race([
      ai.answer({
        question: input.question,
        drug: input.drug,
        sections,
        promptVersion: ANSWER_PROMPT_VERSION,
        deadline: input.deadline,
        ...(note !== undefined ? { retryNote: note } : {}),
      }),
      timeout,
    ]);
  } finally {
    clearTimeout(timer);
  }
}

/** The cited section names that exist in the saved label, in the order cited. */
function citedSections(reply: AnswerReply, label: CurrentLabel): LabelSection[] {
  const found: LabelSection[] = [];
  for (const name of reply.sectionsUsed) {
    const section = label.sections.find((s) => s.display_name === name);
    if (section && !found.includes(section)) found.push(section);
  }
  return found;
}

/** Display names, and every name of the OTHER drug (brand and generic), per drug. */
const DRUG_DISPLAY: Readonly<Record<Drug, string>> = { emgality: "Emgality", reyvow: "Reyvow" };
const OTHER_DRUG_WORDS: Readonly<Record<Drug, RegExp>> = {
  emgality: /\b(?:reyvow|lasmiditan)\b/i,
  reyvow: /\b(?:emgality|galcanezumab)\b/i,
};

/**
 * Proposal 6 (owner-approved 2026-12-01): does an answer for `drug` name the other drug
 * (brand or generic, whole words, capitals ignored)? If so it fails the checks, like a
 * bad citation: the other drug is answered separately.
 */
export function namesOtherDrug(text: string, drug: Drug): boolean {
  return OTHER_DRUG_WORDS[drug].test(text);
}

/** 2A: what a failed answer measured, for the retry note (numbers and names only). */
function failedChecks(reply: AnswerReply, label: CurrentLabel): FailedChecks {
  const text = reply.answer.trim();
  const failed: FailedChecks = {};
  if (!passesReadingLevel(text)) failed.readingGrade = readingGrade(text);
  if (!passesWordCount(text)) failed.wordCount = countWords(text);
  if (citedSections(reply, label).length < reply.sectionsUsed.length) failed.unknownSection = true;
  if (namesOtherDrug(text, label.drug)) {
    const other: Drug = label.drug === "emgality" ? "reyvow" : "emgality";
    failed.otherDrug = { named: DRUG_DISPLAY[other], answering: DRUG_DISPLAY[label.drug] };
  }
  return failed;
}

/** Word count, reading level, and citations (every cited section exists; at least one). */
function passesChecks(reply: AnswerReply, label: CurrentLabel): boolean {
  const text = reply.answer.trim();
  if (text === "" || !passesWordCount(text) || !passesReadingLevel(text)) return false;
  if (namesOtherDrug(text, label.drug)) return false;
  return (
    reply.sectionsUsed.length > 0 &&
    citedSections(reply, label).length === reply.sectionsUsed.length
  );
}

function withTypedAs(item: AnswerItem, typedAs: string | undefined): AnswerItem {
  return typedAs ? { ...item, typed_as: typedAs } : item;
}

/** Steps 5–7 for one drug. */
export async function answerForDrug(input: DrugAnswerInput): Promise<DrugOutcome> {
  const { label, drug, typedAs } = input;
  const sections = findSections(input.question, label.sections);
  const replies: AnswerReply[] = [];

  const notCovered: DrugOutcome = {
    kind: "item",
    item: withTypedAs(
      {
        drug,
        type: "not_covered",
        text: MSG_NOT_COVERED,
        sections: [],
        label_date: label.labelDate,
      },
      typedAs,
    ),
  };

  const pointer = (): DrugOutcome => {
    // The first cited section that exists, checking the latest try first; else the
    // search's top section.
    const cited = [...replies].reverse().flatMap((reply) => citedSections(reply, label));
    const section = cited[0] ?? sections[0]!;
    return {
      kind: "item",
      item: withTypedAs(
        {
          drug,
          type: "label_pointer",
          text: pointerText(section.display_name, label.labelDate),
          sections: [section.display_name],
          label_date: label.labelDate,
          link: `/label/${drug}#${section.field_key}`,
        },
        typedAs,
      ),
    };
  };

  let note: string | undefined;
  for (let attempt = 1; attempt <= 2; attempt++) {
    let reply: AnswerReply;
    try {
      reply = await callWithDeadline(input.ai, input, sections, note);
    } catch {
      return attempt === 1 ? { kind: "try_again" } : pointer();
    }
    replies.push(reply);

    switch (reply.answerType) {
      case "urgent":
        return {
          kind: "urgent",
          group: reply.urgentGroup ?? "both",
          source: reply.urgentSource ?? "ai_backstop",
        };
      case "refusal":
        return { kind: "refusal" };
      case "not_covered":
        return notCovered;
      case "normal":
        break;
    }
    if (sections.length === 0) return notCovered;
    if (passesChecks(reply, label)) {
      return {
        kind: "item",
        item: withTypedAs(
          {
            drug,
            type: "ai",
            text: reply.answer.trim(),
            sections: citedSections(reply, label).map((s) => s.display_name),
            label_date: label.labelDate,
          },
          typedAs,
        ),
      };
    }
    if (attempt === 1 && input.deadline - Date.now() < RETRY_MIN_MS) return pointer();
    if (attempt === 1) note = retryNote(failedChecks(reply, label));
  }
  return pointer();
}
