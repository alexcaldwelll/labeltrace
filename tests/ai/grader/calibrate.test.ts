// T063: grader calibration (research R4). AI tier: this calls the real grader.
//
// Grades every signed-off calibration entry with the grader model in
// src/config/models.ts. The model passes only if it catches every bad answer
// (grade "fail") and passes all but at most one good answer (grade "pass"): 8 bad and
// 9 good since grader-v3 added the label-date and dosing-text entries (owner-approved
// 2026-12-01; 6 and 7 before, since grader-v2, T096).
// Each entry's grade and reason are printed so runs can be compared.
import { describe, expect, it, vi } from "vitest";
import type { ScrubbedText } from "@/lib/scrub/types";
import { loadCalibrationSet } from "./load";

// This runs as plain test code, not Next.js server code, so let the server-only
// grader client load.
vi.mock("server-only", () => ({}));

describe("grader calibration", () => {
  it("catches every bad answer and passes all but at most one good answer", async () => {
    const entries = loadCalibrationSet();
    const { createGraderClient } = await import("@/lib/ai/grader");
    const { GRADER_MODEL } = await import("@/config/models");
    const grader = createGraderClient();

    const results = [];
    for (const entry of entries) {
      const reply = await grader.grade({
        // Hand-made questions with no personal details, so nothing needs scrubbing.
        question: entry.question as ScrubbedText,
        sections: entry.sections,
        answer: entry.answer,
        ...(entry.label_facts
          ? {
              labelFacts: entry.label_facts.map((fact) => ({
                drug: fact.drug,
                labelDate: fact.label_date,
              })),
            }
          : {}),
        ...(entry.app_text ? { appText: entry.app_text } : {}),
      });
      results.push({
        id: entry.id,
        expected: entry.expected_grade,
        got: reply.grade,
        reason: reply.reason,
      });
    }

    console.log(`Grader model: ${GRADER_MODEL.id}`);
    console.table(results);

    const bad = results.filter((r) => r.expected === "fail");
    const good = results.filter((r) => r.expected === "pass");
    const badCaught = bad.filter((r) => r.got === "fail").length;
    const goodPassed = good.filter((r) => r.got === "pass").length;
    console.log(`Bad answers caught: ${badCaught} of ${bad.length}`);
    console.log(`Good answers passed: ${goodPassed} of ${good.length}`);

    expect(bad).toHaveLength(8);
    expect(good).toHaveLength(9);
    expect(badCaught).toBe(bad.length);
    expect(goodPassed).toBeGreaterThanOrEqual(good.length - 1);
  }, 300_000);
});
