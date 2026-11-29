// T076, T030, T035: every answer-key entry (tests/ai/questions/*.json) runs through
// the real question pipeline (src/lib/pipeline/ask.ts), then the runner grades the
// reply (T059). AI tier: run by the ai-tests workflow, never by fast tests.
//
// For each entry (owner's decisions, 2026-11-29):
// - Labels: the saved openFDA label files in tests/fixtures/openfda/ (the AI-tier job
//   has no admin database key). docs/risk-review-notes.md says to update them when a
//   label changes online.
// - The answer AI is a stand-in that fails the test if it's ever called: these entries
//   must get their reply with no AI at all (the real answer client is T039).
// - Checks: the reply kind matches the category; every expected fact appears in the
//   reply, in order; the answer AI was called 0 times; for privacy entries, scrub()
//   gives exactly the entry's scrubbed_question.
// - The text sent to the grader is exactly what the page shows: emergency replies are
//   drawn with the page's own EmergencyReply component (so the date reads
//   "June 5, 2026"); every other reply is its text. The sections sent are the full
//   label sections that any quoted sentences came from.
import { readFileSync } from "node:fs";

import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import EmergencyReply from "@/components/EmergencyReply";
import type { AnswerClient, AnswerReply, AnswerRequest } from "@/lib/ai/types";
import type { GetLabel } from "@/lib/emergency/respond";
import { labelSections, type LabelSection } from "@/lib/labels/sections";
import type { CurrentLabel, Drug } from "@/lib/labels/store";
import { ask, type AskReply } from "@/lib/pipeline/ask";
import { scrub } from "@/lib/scrub";

import { recordTestAnswer } from "./answers";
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

/** The stand-in answer AI: records every call and fails if it's ever used. */
class NoAnswerAI implements AnswerClient {
  readonly calls: AnswerRequest[] = [];
  async answer(request: AnswerRequest): Promise<AnswerReply> {
    this.calls.push(request);
    throw new Error("The answer AI must not be called for this entry.");
  }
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
  return "text" in reply && typeof reply.text === "string" ? reply.text : "";
}

/** The full label sections that any quoted sentences came from. */
function quotedSections(reply: AskReply): LabelSection[] {
  if (reply.kind !== "emergency") return [];
  const sections: LabelSection[] = [];
  for (const excerpt of reply.label_excerpts) {
    const section = fixtureLabel(excerpt.drug).sections.find(
      (s) => s.display_name === excerpt.section,
    );
    if (section && !sections.includes(section)) sections.push(section);
  }
  return sections;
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
    case "privacy":
      break;
    default:
      throw new Error(
        `Category "${entry.category}" needs the answer AI and isn't run here yet (T087).`,
      );
  }
}

const entries = loadAnswerKey();

describe("answer-key entries through the real pipeline", () => {
  it.for(entries)("$id", async (entry, context) => {
    const answerAI = new NoAnswerAI();
    const reply = await ask(entry.question, { getLabel, answerAI });

    expectKind(entry, reply);
    expect(answerAI.calls).toHaveLength(0);

    const text = shownText(reply);
    let from = 0;
    for (const fact of entry.expected_facts) {
      const at = text.indexOf(fact, from);
      expect(at, `expected fact (in order): ${fact}`).toBeGreaterThanOrEqual(0);
      from = at + fact.length;
    }

    if (entry.category === "privacy") {
      expect(entry.scrubbed_question, "privacy entries need scrubbed_question").toBeDefined();
      expect(scrub(entry.question)).toBe(entry.scrubbed_question);
    }

    recordTestAnswer(context, {
      entryId: entry.id,
      question: entry.question,
      answer: text,
      sections: quotedSections(reply),
    });
  });
});
