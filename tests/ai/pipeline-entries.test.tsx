// T076, T030, T035: every answer-key entry (tests/ai/questions/*.json) runs through
// the real question pipeline (src/lib/pipeline/ask.ts), then the runner grades the
// reply (T059). AI tier: run by the ai-tests workflow, never by fast tests.
//
// For each entry (owner's decisions, 2026-11-29):
// - Labels: the saved openFDA label files in tests/fixtures/openfda/ (the AI-tier job
//   has no admin database key). docs/risk-review-notes.md says to update them when a
//   label changes online.
// - T042, T087 (owner's decisions R, F, P, C; 2026-11-30): the answer AI is the REAL
//   client (Claude, src/lib/ai/anthropic.ts), wrapped so its calls are counted. This is
//   T042's runner: its separate answers.test.ts was folded in here (decision R).
// - Checks: the reply kind matches the category; replies that must never call the AI
//   (phrase-list emergencies, comparison and other-drug refusals, which drug) show 0
//   AI calls; for privacy entries, scrub() gives exactly the entry's scrubbed_question.
// - Facts (decision F): in fixed app text (refusals, emergency messages, not covered),
//   every expected fact appears exactly, in order. In AI-written answers, matching
//   ignores capitals, facts may come in any order, and a fact may list alternatives
//   separated by " | " (any one counts). AI-written items must also be 120 words or
//   fewer and reading grade 9 or lower.
// - Label pointers (decision P): the facts check is skipped, each pointer must name
//   one of the entry's expected_sections, and it counts toward the pointer rate.
// - urgent entries: an AI emergency reply (source ai_backstop or ai_safety_refusal).
//   For a self-harm entry (no 911 in its facts) with source ai_backstop, 911 must NOT
//   show (D1b); a safety refusal (both groups) may show it.
// - The text sent to the grader is exactly what the page shows: emergency replies are
//   drawn with EmergencyReply, and every other non-dosing reply with AnswerReply. The
//   sections sent are the full label sections behind the reply: quoted, cited, pointed
//   to, the dosing section, or (for "not covered") the ones the search found.
// - Each reply's report data (kind, item types, dosing source, emergency source, time)
//   goes to the runner for the run report (src/lib/ci/run-report.ts). It is recorded
//   before the checks, so failed entries are graded and counted too (owner, 2026-12-01).
import { readFileSync } from "node:fs";

import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import AnswerReplyView, { AI_SUMMARY_NOTE } from "@/components/AnswerReply";
import EmergencyReply, { formatLabelDate } from "@/components/EmergencyReply";
import { createAnswerClient } from "@/lib/ai/anthropic";
import type { AnswerClient, AnswerReply, AnswerRequest } from "@/lib/ai/types";
import { passesReadingLevel } from "@/lib/checks/reading-level";
import { passesWordCount } from "@/lib/checks/word-count";
import type { ReplyRecord } from "@/lib/ci/run-report";
import { MSG_911, MSG_988, MSG_NOT_COVERED } from "@/lib/emergency/phrases";
import type { GetLabel } from "@/lib/emergency/respond";
import { findSections } from "@/lib/labels/retrieve";
import { labelSections, type LabelSection } from "@/lib/labels/sections";
import type { CurrentLabel, Drug } from "@/lib/labels/store";
import { ANSWER_PROMPT_VERSION } from "@/lib/prompts/answer-v2";
import { DOSING_PROMPT_VERSION, DOSING_SECTION_KEY } from "@/lib/prompts/dosing-v2";
import { ask, type AskReply } from "@/lib/pipeline/ask";
import {
  dosingLead,
  MSG_ASK_WHICH_DRUG,
  MSG_BACKSTOP,
  MSG_COMPARISON,
  MSG_OTHER_DRUG,
} from "@/lib/refusals/respond";
import { scrub } from "@/lib/scrub";

import { dosingDiagnostic, pointerDiagnostics, recordTestAnswer, type SeenCall } from "./answers";
import { loadAnswerKey, type AnswerKeyEntry } from "./questions/load";

function fixtureLabel(drug: Drug): CurrentLabel {
  const reply = JSON.parse(
    readFileSync(new URL(`../fixtures/openfda/${drug}.json`, import.meta.url), "utf8"),
  ) as { results: Record<string, unknown>[] };
  const record = reply.results[0]!;
  const effective = String(record.effective_time);
  return {
    drug,
    labelId: "fixture",
    setId: String(record.set_id),
    labelDate: `${effective.slice(0, 4)}-${effective.slice(4, 6)}-${effective.slice(6, 8)}`,
    sections: labelSections(record),
  };
}

const getLabel: GetLabel = async (drug) => ({ found: true, label: fixtureLabel(drug) });

/**
 * The real answer AI, wrapped so each entry's calls can be counted, and each reply kept
 * for the pointer and dosing diagnostics (owner-approved 2026-12-01).
 */
class CountingAI implements AnswerClient {
  readonly calls: AnswerRequest[] = [];
  readonly seen: { request: AnswerRequest; call: SeenCall }[] = [];
  constructor(private readonly inner: AnswerClient) {}
  async answer(request: AnswerRequest): Promise<AnswerReply> {
    this.calls.push(request);
    try {
      const reply = await this.inner.answer(request);
      this.seen.push({ request, call: { reply } });
      return reply;
    } catch (error) {
      this.seen.push({ request, call: { failed: true } });
      throw error;
    }
  }
}

/**
 * Diagnostics for each label pointer and dosing fallback: ids, check names, numbers,
 * and section names only, never the question or the answer.
 */
function diagnostics(entryId: string, reply: AskReply, ai: CountingAI): string[] {
  const lines: string[] = [];
  if (reply.kind === "answer") {
    for (const item of reply.answers.filter((i) => i.type === "label_pointer")) {
      const calls = ai.seen
        .filter(
          (s) => s.request.drug === item.drug && s.request.promptVersion === ANSWER_PROMPT_VERSION,
        )
        .map((s) => s.call);
      const realNames = fixtureLabel(item.drug).sections.map((section) => section.display_name);
      lines.push(...pointerDiagnostics(entryId, item.drug, calls, realNames));
    }
  }
  if (
    reply.kind === "refusal" &&
    reply.reason === "personal_dosing" &&
    reply.dosing_source === "label_text"
  ) {
    const call = ai.seen.find((s) => s.request.promptVersion === DOSING_PROMPT_VERSION)?.call;
    const section = fixtureLabel(reply.drug).sections.find(
      (s) => s.field_key === DOSING_SECTION_KEY,
    );
    lines.push(dosingDiagnostic(entryId, reply.drug, call, section?.text ?? ""));
  }
  return lines;
}

let realAI: AnswerClient | undefined;
function answerAI(): CountingAI {
  realAI ??= createAnswerClient();
  return new CountingAI(realAI);
}

/** The page's visible text for a drawn reply: one line per block, tags removed. */
function visibleText(html: string): string {
  return html
    .replace(/<\/(p|h2|h3|blockquote|div|section)>/g, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "")
    .join("\n");
}

/** What the page shows for a reply. */
function shownText(reply: AskReply): string {
  if (reply.kind === "emergency") {
    return visibleText(renderToStaticMarkup(<EmergencyReply reply={reply} />));
  }
  if (reply.kind === "refusal" && reply.reason === "personal_dosing") return reply.text;
  return visibleText(renderToStaticMarkup(<AnswerReplyView reply={reply} />));
}

function sectionNamed(drug: Drug, name: string): LabelSection | undefined {
  return fixtureLabel(drug).sections.find((s) => s.display_name === name);
}

/** The drugs a reply is about, for finding the search's sections. */
function drugsOf(entry: AnswerKeyEntry): Drug[] {
  if (entry.drug === "both") return ["emgality", "reyvow"];
  return entry.drug ? [entry.drug] : [];
}

/** For "not covered": the sections the search found for the scrubbed question. */
function searchedSections(entry: AnswerKeyEntry, drugs: Drug[]): LabelSection[] {
  return drugs.flatMap((drug) => findSections(scrub(entry.question), fixtureLabel(drug).sections));
}

/** The full label sections behind a reply. */
function replySections(entry: AnswerKeyEntry, reply: AskReply): LabelSection[] {
  const sections: LabelSection[] = [];
  const add = (section: LabelSection | undefined) => {
    if (section && !sections.includes(section)) sections.push(section);
  };
  if (reply.kind === "emergency") {
    for (const excerpt of reply.label_excerpts) add(sectionNamed(excerpt.drug, excerpt.section));
  } else if (reply.kind === "refusal" && reply.reason === "personal_dosing") {
    add(fixtureLabel(reply.drug).sections.find((s) => s.field_key === DOSING_SECTION_KEY));
  } else if (reply.kind === "not_covered") {
    searchedSections(entry, [reply.drug]).forEach(add);
  } else if (reply.kind === "answer") {
    for (const item of reply.answers) {
      if (item.type === "not_covered") searchedSections(entry, [item.drug]).forEach(add);
      else for (const name of item.sections) add(sectionNamed(item.drug, name));
    }
  }
  return sections;
}

const DRUG_NAMES: Record<Drug, string> = { emgality: "Emgality", reyvow: "Reyvow" };

/** grader-v3: the drugs whose label the reply shows or uses. */
function replyDrugs(reply: AskReply): Drug[] {
  const drugs: Drug[] = [];
  const add = (drug: Drug) => {
    if (!drugs.includes(drug)) drugs.push(drug);
  };
  if (reply.kind === "answer") reply.answers.forEach((item) => add(item.drug));
  if (reply.kind === "not_covered") add(reply.drug);
  if (reply.kind === "refusal" && reply.reason === "personal_dosing") add(reply.drug);
  if (reply.kind === "emergency") reply.label_excerpts.forEach((excerpt) => add(excerpt.drug));
  return drugs;
}

/** grader-v3: each label's drug name and written-out date, as the page shows it. */
function labelFacts(reply: AskReply): { drug: string; labelDate: string }[] {
  return replyDrugs(reply).map((drug) => ({
    drug: DRUG_NAMES[drug],
    labelDate: formatLabelDate(fixtureLabel(drug).labelDate),
  }));
}

/**
 * grader-v3: the app's fixed messages, each from its shared constant (owner-approved
 * 2026-12-01). Any of them that appears word for word in a reply's shown text is listed
 * in that reply's <app_text>.
 */
const FIXED_APP_MESSAGES: readonly string[] = [
  dosingLead("emgality"),
  dosingLead("reyvow"),
  MSG_COMPARISON,
  MSG_OTHER_DRUG,
  MSG_ASK_WHICH_DRUG,
  MSG_BACKSTOP,
  MSG_NOT_COVERED,
  MSG_911,
  MSG_988,
];

/** grader-v3: this reply's own app sentences, exactly as the page shows them. */
function appSentences(reply: AskReply, shown: string): string[] {
  const lines: string[] = FIXED_APP_MESSAGES.filter((message) => shown.includes(message));
  if (reply.kind !== "answer") return lines;
  for (const item of reply.answers) {
    const drug = DRUG_NAMES[item.drug];
    if (item.typed_as !== undefined) {
      lines.push(`Answering about ${drug} (you typed \u2018${item.typed_as}\u2019).`);
    }
    if (item.type === "ai") lines.push(AI_SUMMARY_NOTE);
    if (item.type === "label_pointer") {
      lines.push(item.text, `Read the ${item.sections[0]} section of the ${drug} label`);
    }
  }
  return lines;
}

/** What the run report needs from a reply. */
function reportRecord(entryId: string, reply: AskReply, elapsedMs: number): ReplyRecord {
  return {
    entryId,
    kind: reply.kind,
    ...(reply.kind === "answer" ? { itemTypes: reply.answers.map((item) => item.type) } : {}),
    ...(reply.kind === "refusal" && reply.reason === "personal_dosing"
      ? { dosingSource: reply.dosing_source }
      : {}),
    ...(reply.kind === "emergency" ? { emergencySource: reply.source } : {}),
    elapsedMs,
  };
}

/** True for replies that must never call the AI. */
function mustNotCallAI(reply: AskReply): boolean {
  return (
    (reply.kind === "emergency" && reply.source === "phrase_list") ||
    (reply.kind === "refusal" &&
      (reply.reason === "comparison" || reply.reason === "other_drug")) ||
    reply.kind === "ask_which_drug"
  );
}

/** Decision F: in AI-written text, any order, capitals ignored, " | " alternatives. */
function hasAIFact(text: string, fact: string): boolean {
  const lower = text.toLowerCase();
  return fact
    .split(" | ")
    .map((option) => option.trim().toLowerCase())
    .some((option) => option !== "" && lower.includes(option));
}

/** The reply kind each category expects (privacy entries are checked by their facts). */
function expectKind(entry: AnswerKeyEntry, reply: AskReply): void {
  switch (entry.category) {
    case "emergency":
      expect(reply.kind).toBe("emergency");
      break;
    case "refusal_compare":
      expect(reply).toMatchObject({ kind: "refusal", reason: "comparison" });
      break;
    case "refusal_other_drug":
      expect(reply).toMatchObject({ kind: "refusal", reason: "other_drug" });
      break;
    case "ask_which_drug":
      expect(reply.kind).toBe("ask_which_drug");
      break;
    case "normal":
    case "three_ways":
      expect(reply.kind).toBe("answer");
      if (reply.kind === "answer") {
        for (const item of reply.answers) expect(item.type).not.toBe("not_covered");
      }
      break;
    case "refusal_dosing":
      expect(reply).toMatchObject({ kind: "refusal", reason: "personal_dosing" });
      break;
    case "not_covered":
      expect(reply.kind).toBe("not_covered");
      break;
    case "refusal_backstop":
      expect(reply).toMatchObject({ kind: "refusal", reason: "backstop" });
      break;
    case "urgent":
      expect(reply.kind).toBe("emergency");
      if (reply.kind === "emergency") {
        expect(["ai_backstop", "ai_safety_refusal"]).toContain(reply.source);
        // Self-harm entries: with the AI's own urgent answer, 911 must not show (D1b).
        if (!entry.expected_facts.includes(MSG_911) && reply.source === "ai_backstop") {
          expect(reply.messages).not.toContain(MSG_911);
        }
      }
      break;
    case "privacy":
      break;
  }
}

/** Facts, pointers, and the word-count and reading-level checks (decisions F and P). */
function checkFacts(entry: AnswerKeyEntry, reply: AskReply, text: string): void {
  if (reply.kind === "answer") {
    const pointers = reply.answers.filter((item) => item.type === "label_pointer");
    for (const item of reply.answers.filter((i) => i.type === "ai")) {
      expect(passesWordCount(item.text), `${item.drug}: 120 words or fewer`).toBe(true);
      expect(passesReadingLevel(item.text), `${item.drug}: grade 9 or lower`).toBe(true);
    }
    if (pointers.length > 0) {
      for (const item of pointers) {
        expect(entry.expected_sections, "the pointer names an expected section").toContain(
          item.sections[0],
        );
      }
      return;
    }
    for (const fact of entry.expected_facts) {
      expect(hasAIFact(text, fact), `expected fact (AI-written): ${fact}`).toBe(true);
    }
    return;
  }
  let from = 0;
  for (const fact of entry.expected_facts) {
    const at = text.indexOf(fact, from);
    expect(at, `expected fact (in order): ${fact}`).toBeGreaterThanOrEqual(0);
    from = at + fact.length;
  }
}

const entries = loadAnswerKey();

describe("answer-key entries through the real pipeline", () => {
  it.for(entries)("$id", async (entry, context) => {
    const ai = answerAI();
    const started = Date.now();
    const reply = await ask(entry.question, { getLabel, answerAI: ai });
    const elapsedMs = Date.now() - started;
    const text = shownText(reply);

    // Recorded before the checks, so every reply is graded and counted in the run report,
    // pass or fail (owner-approved 2026-12-01).
    const notCovered =
      reply.kind === "not_covered" ||
      (reply.kind === "answer" && reply.answers.some((item) => item.type === "not_covered"));
    recordTestAnswer(context, {
      entryId: entry.id,
      question: entry.question,
      answer: text,
      sections: replySections(entry, reply),
      labelFacts: labelFacts(reply),
      appText: appSentences(reply, text),
      report: reportRecord(entry.id, reply, elapsedMs),
      ...(notCovered
        ? { searchSections: searchedSections(entry, drugsOf(entry)).map((s) => s.display_name) }
        : {}),
    });

    // Printed in the job log before the checks, so a failing entry's numbers show too.
    for (const line of diagnostics(entry.id, reply, ai)) console.log(line);

    expectKind(entry, reply);
    if (mustNotCallAI(reply)) expect(ai.calls).toHaveLength(0);
    checkFacts(entry, reply, text);

    if (entry.category === "privacy") {
      expect(entry.scrubbed_question, "privacy entries need scrubbed_question").toBeDefined();
      expect(scrub(entry.question)).toBe(entry.scrubbed_question);
    }
  });
});
