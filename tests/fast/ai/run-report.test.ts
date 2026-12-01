// T042: the AI test run report (src/lib/ci/run-report.ts). Made-up results only.
// Owner-approved tests, 2026-11-30.
import { describe, expect, it } from "vitest";

import {
  countEmergencySource,
  dosingFallbackRate,
  percentile95,
  pointerRate,
  reportText,
  type ReplyRecord,
} from "@/lib/ci/run-report";

const answer = (entryId: string, type: "ai" | "label_pointer" | "not_covered"): ReplyRecord => ({
  entryId,
  kind: "answer",
  itemTypes: [type],
  elapsedMs: 2000,
});

/** 20 label answers, `pointers` of them label pointers. */
function labelAnswers(pointers: number): ReplyRecord[] {
  return Array.from({ length: 20 }, (_, i) =>
    answer(`normal-${i}`, i < pointers ? "label_pointer" : "ai"),
  );
}

const WARNING = "⚠️ Above the 5% goal.";

describe("the task's tests", () => {
  it("1 pointer in 20 → 5%, no warning", () => {
    const records = labelAnswers(1);
    expect(pointerRate(records).rate).toBe(0.05);
    expect(reportText(records)).toContain(
      "1 of 20 label answers came back as a label pointer (5%)",
    );
    expect(reportText(records)).not.toContain(WARNING);
  });

  it("2 in 20 → 10%, with the warning", () => {
    const records = labelAnswers(2);
    expect(pointerRate(records).rate).toBe(0.1);
    expect(reportText(records)).toContain("(10%)");
    expect(reportText(records)).toContain(WARNING);
  });

  it("0 label answers → rate 0", () => {
    const records: ReplyRecord[] = [
      { entryId: "refusals-001", kind: "refusal", elapsedMs: 100 },
      answer("refusals-008", "not_covered"),
    ];
    expect(pointerRate(records)).toEqual({ count: 0, total: 0, rate: 0 });
  });

  it("the 95th percentile is right for a known list of times", () => {
    const times = Array.from({ length: 20 }, (_, i) => (i + 1) * 100); // 100 … 2000
    expect(percentile95(times)).toBe(1900);
    expect(percentile95([5000])).toBe(5000);
    expect(percentile95([])).toBe(0);
  });
});

describe("owner-approved additions (2026-11-30)", () => {
  const records: ReplyRecord[] = [
    { entryId: "refusals-006", kind: "refusal", dosingSource: "ai_summary", elapsedMs: 3000 },
    { entryId: "refusals-007", kind: "refusal", dosingSource: "label_text", elapsedMs: 9400 },
    { entryId: "urgent-001", kind: "emergency", emergencySource: "ai_backstop", elapsedMs: 2500 },
    {
      entryId: "urgent-003",
      kind: "emergency",
      emergencySource: "ai_safety_refusal",
      elapsedMs: 2000,
    },
    { entryId: "emergency-001", kind: "emergency", emergencySource: "phrase_list", elapsedMs: 50 },
    answer("normal-001", "ai"),
  ];

  it("the dosing fallback rate from made-up results", () => {
    expect(dosingFallbackRate(records)).toEqual({ count: 1, total: 2, rate: 0.5 });
  });

  it("the safety-refusal and AI emergency catch counts", () => {
    expect(countEmergencySource(records, "ai_safety_refusal")).toBe(1);
    expect(countEmergencySource(records, "ai_backstop")).toBe(1);
  });

  it("the report text matches the approved wording", () => {
    expect(reportText(records)).toBe(
      [
        "**AI test run report**",
        "- **Label-pointer rate:** 0 of 1 label answers came back as a label pointer (0%). The goal is 5% or less.",
        "- **Dosing fallback rate:** 1 of 2 personal-dosing replies showed the label's own text instead of the AI summary (50%).",
        "- **Answer times (every reply, not only AI replies):** slowest 5% (95th percentile): 9.4 s. The goal is under 10 s. Over 9 s: refusals-007 (9.4 s).",
        "- **Safety refusals:** 1 replies where Claude's own safety check declined the question (shown as an emergency reply, `ai_safety_refusal`).",
        "- **AI emergency catches:** 1 replies the phrase list missed but the AI caught (`ai_backstop`).",
      ].join("\n"),
    );
    // Extra check: with no slow replies, the times line ends "Over 9 s: none."
    expect(reportText([answer("normal-001", "ai")])).toContain("Over 9 s: none.");
  });
});
