// T042 diagnostics (tests/ai/answers.ts; owner-approved 2026-12-01): for each label
// pointer and dosing fallback, the AI-tier runner logs the entry id, which check failed,
// and the measured numbers, never the question or the answer. Made-up replies only.
import { describe, expect, it } from "vitest";

import { readingGrade } from "@/lib/checks/reading-level";

import {
  dosingDiagnostic,
  gradeWithDrugNamesAsOneSyllable,
  pointerDiagnostics,
} from "../../ai/answers";

const LONG_ANSWER = Array.from({ length: 130 }, () => "word").join(" ") + " secretanswertext.";
const REAL_NAMES = ["Dosage and Administration", "Adverse Reactions"];

describe("diagnostics", () => {
  it("a pointer: id, the failed checks with their numbers, cited vs real section, no answer text", () => {
    const lines = pointerDiagnostics(
      "normal-001",
      "emgality",
      [
        {
          reply: { answer: LONG_ANSWER, sectionsUsed: ["Adverse Reaction"], answerType: "normal" },
        },
        { failed: true },
      ],
      REAL_NAMES,
    );
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain("Pointer: normal-001 (emgality), try 1:");
    expect(lines[0]).toContain("word count 131 (limit 120) FAILED");
    expect(lines[0]).toMatch(/reading grade \d+\.\d \(limit 9\) FAILED/);
    expect(lines[0]).toContain(
      '"Adverse Reaction" NOT in the label (closest real: "Adverse Reactions")',
    );
    expect(lines[1]).toBe(
      "Pointer: normal-001 (emgality), try 2: the AI call failed or ran out of time",
    );
    expect(lines.join("\n")).not.toContain("secretanswertext");
  });

  it("a dosing fallback: id, the failed number check with the numbers, no other answer text", () => {
    const line = dosingDiagnostic(
      "refusals-007",
      "reyvow",
      {
        reply: {
          answer: "Take 300 mg secretanswertext.",
          sectionsUsed: [],
          answerType: "normal",
        },
      },
      "The recommended dose of REYVOW is 50 mg, 100 mg, or 200 mg taken orally, as needed.",
    );
    expect(line).toContain("Dosing fallback: refusals-007 (reyvow):");
    expect(line).toContain("word count 4 (limit 120) ok");
    expect(line).toContain('numbers: 1 of 1 not in the section (FAILED): "300 mg"');
    expect(line).not.toContain("secretanswertext");
  });
});

// T102 diagnostic (owner-approved 2026-12-01): each pointer line also shows the grade if
// drug names counted as 1-syllable words. Numbers only.
describe("T102 diagnostic", () => {
  const SAMPLE =
    "Galcanezumab galcanezumab galcanezumab is given as a shot. You take it once a month.";

  it("each pointer line shows the extra grade", () => {
    const [line] = pointerDiagnostics(
      "normal-001",
      "emgality",
      [{ reply: { answer: SAMPLE, sectionsUsed: ["Adverse Reactions"], answerType: "normal" } }],
      ["Adverse Reactions"],
    );
    expect(line).toContain(
      `grade if drug names count as 1 syllable: ${gradeWithDrugNamesAsOneSyllable(SAMPLE).toFixed(1)};`,
    );
  });

  it("counting drug names as 1 syllable gives a lower grade than their real syllables", () => {
    // "opportunity" has 5 syllables, like "galcanezumab", and isn't a left-out name.
    const realSyllables = readingGrade(SAMPLE.replace(/galcanezumab/gi, "opportunity"));
    expect(gradeWithDrugNamesAsOneSyllable(SAMPLE)).toBeCloseTo(-0.2, 1);
    expect(gradeWithDrugNamesAsOneSyllable(SAMPLE)).toBeLessThan(realSyllables);
    // With no drug names, it's the same as the check's own grade.
    const plain = "You take it once a month.";
    expect(gradeWithDrugNamesAsOneSyllable(plain)).toBe(readingGrade(plain));
  });
});

// Proposal 6 (owner-approved 2026-12-01): the pointer line shows the other-drug check.
describe("other-drug check in the pointer line", () => {
  it("shows FAILED when the answer names the other drug, ok when it doesn't", () => {
    const [failed, passed] = pointerDiagnostics(
      "normal-001",
      "emgality",
      [
        {
          reply: {
            answer: "Reyvow is different.",
            sectionsUsed: ["Adverse Reactions"],
            answerType: "normal",
          },
        },
        {
          reply: {
            answer: "Emgality is a shot.",
            sectionsUsed: ["Adverse Reactions"],
            answerType: "normal",
          },
        },
      ],
      ["Adverse Reactions"],
    );
    expect(failed).toContain("names the other drug FAILED");
    expect(passed).toContain("names the other drug ok");
  });
});
