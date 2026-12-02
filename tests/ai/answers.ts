// T059: how an AI-tier test hands its finished answer to the runner for grading
// (owner's decision 1A, 2026-11-27).
//
// Each answer test calls recordTestAnswer() with its Vitest test context. The answer
// is attached to that test's metadata, which Vitest sends back to the runner
// (tests/ai/setup.ts) when the tests finish. The runner then scrubs the question,
// grades the answer with the second-AI grader, and saves the grade.
//
// The question is the raw test question (made-up details only); the runner scrubs it
// before it goes to the grader or the database. The grader calibration test doesn't
// use this: its hand-made answers aren't test answers.
import type { TestContext } from "vitest";

import type { AnswerReply } from "@/lib/ai/types";
import { checkDosingNumbers } from "@/lib/checks/dosing-numbers";
import { MAX_READING_GRADE, readingGrade } from "@/lib/checks/reading-level";
import { countWords } from "@/lib/checks/word-count";
import { ANSWER_MAX_WORDS } from "@/lib/prompts/answer-v1";
import { namesOtherDrug } from "@/lib/pipeline/answer";
import { editDistance } from "@/lib/text/match";

import type { ReplyRecord } from "@/lib/ci/run-report";
import type { LabelSection } from "@/lib/labels/sections";

/** One finished test answer, waiting to be graded. */
export type TestAnswer = {
  /** The answer-key entry's id. */
  entryId: string;
  /** The raw test question (scrubbed by the runner before grading). */
  question: string;
  /** The reply text the app showed. */
  answer: string;
  /** The label sections behind the reply (may be empty, for example a refusal). */
  sections: LabelSection[];
  /** grader-v3: each label's drug name and written-out label date, for the grader. */
  labelFacts?: { drug: string; labelDate: string }[];
  /** grader-v3: this reply's own app sentences, exactly as the page shows them. */
  appText?: string[];
  /** T042: what the run report needs from this reply (src/lib/ci/run-report.ts). */
  report?: ReplyRecord;
  /**
   * T087 (owner, 2026-11-30): for "not covered" replies, the section names the search
   * found. Section names only, never question text, so the runner may print them.
   */
  searchSections?: string[];
};

declare module "vitest" {
  interface TaskMeta {
    testAnswer?: TestAnswer;
  }
}

/** Attaches a finished answer to this test, so the runner grades it. */
export function recordTestAnswer(context: Pick<TestContext, "task">, answer: TestAnswer): void {
  context.task.meta.testAnswer = answer;
}

// T042 diagnostics (owner-approved 2026-12-01): for each label pointer and each dosing
// fallback, the runner logs the entry id, which check failed, and the measured numbers
// (word count, reading grade, and each cited section name next to the real one). Ids,
// check names, numbers, and section names only: never the question or the answer.

/** One answer AI call the runner saw: its reply, or that it failed. */
export type SeenCall = { reply: AnswerReply } | { failed: true };

function cutName(name: string): string {
  return name.length > 60 ? `${name.slice(0, 60)}…` : name;
}

/** A cited section name, and the real one: itself if it exists, else the closest. */
function citedVsReal(cited: string, realNames: readonly string[]): string {
  if (realNames.includes(cited)) return `"${cutName(cited)}" ok`;
  const closest = [...realNames].sort(
    (a, b) =>
      editDistance(cited.toLowerCase(), a.toLowerCase()) -
      editDistance(cited.toLowerCase(), b.toLowerCase()),
  )[0];
  return `"${cutName(cited)}" NOT in the label${closest ? ` (closest real: "${closest}")` : ""}`;
}

function measured(answer: string): string {
  const words = countWords(answer);
  const grade = readingGrade(answer);
  return (
    `word count ${words} (limit ${ANSWER_MAX_WORDS}) ${words <= ANSWER_MAX_WORDS ? "ok" : "FAILED"}; ` +
    `reading grade ${grade.toFixed(1)} (limit ${MAX_READING_GRADE}) ${grade <= MAX_READING_GRADE ? "ok" : "FAILED"}`
  );
}

/**
 * T102 diagnostic (owner-approved 2026-12-01): the reading grade if our drug names
 * counted as 1-syllable words, instead of being left out of the score. Each name is
 * swapped for "drug" (1 syllable) before scoring. Numbers only; the check itself is
 * unchanged.
 */
export function gradeWithDrugNamesAsOneSyllable(answer: string): number {
  return readingGrade(
    answer.replace(/\b(?:galcanezumab-gnlm|galcanezumab|lasmiditan|emgality|reyvow)\b/gi, "drug"),
  );
}

/** One line per answer AI try for a label-pointer item. */
export function pointerDiagnostics(
  entryId: string,
  drug: "emgality" | "reyvow",
  calls: readonly SeenCall[],
  realNames: readonly string[],
): string[] {
  return calls.map((call, i) => {
    const start = `Pointer: ${entryId} (${drug}), try ${i + 1}: `;
    if ("failed" in call) return `${start}the AI call failed or ran out of time`;
    if (call.reply.answerType !== "normal")
      return `${start}the AI returned ${call.reply.answerType}`;
    const cited = call.reply.sectionsUsed;
    return (
      `${start}${measured(call.reply.answer)}; grade if drug names count as 1 syllable: ` +
      `${gradeWithDrugNamesAsOneSyllable(call.reply.answer).toFixed(1)}; ` +
      `names the other drug ${namesOtherDrug(call.reply.answer, drug) ? "FAILED" : "ok"}; cited ` +
      (cited.length === 0
        ? "nothing (FAILED)"
        : cited.map((name) => citedVsReal(name, realNames)).join(", "))
    );
  });
}

/** One line for a dosing reply that fell back to the label's own text. */
export function dosingDiagnostic(
  entryId: string,
  drug: string,
  call: SeenCall | undefined,
  sectionText: string,
): string {
  const start = `Dosing fallback: ${entryId} (${drug}): `;
  if (!call || "failed" in call) return `${start}the AI call failed or ran out of time`;
  if (call.reply.answerType !== "normal") return `${start}the AI returned ${call.reply.answerType}`;
  if (call.reply.answer.trim() === "") return `${start}the AI returned an empty summary`;
  const numbers = checkDosingNumbers(call.reply.answer.trim(), sectionText);
  return (
    `${start}${measured(call.reply.answer.trim())}; numbers: ` +
    (numbers.ok
      ? `all ${numbers.claims.length} found in the section ok`
      : `${numbers.missing.length} of ${numbers.claims.length} not in the section (FAILED): ` +
        numbers.missing.map((claim) => `"${claim.text}"`).join(", "))
  );
}
