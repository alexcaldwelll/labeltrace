// T063 (X1): tests for the grader calibration loader (tests/ai/grader/load.ts).
// Uses made-up entries, plus a raw read of the real file. No AI calls.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { MSG_911, MSG_988, MSG_NOT_COVERED } from "@/lib/emergency/phrases";
import {
  dosingLead,
  MSG_ASK_WHICH_DRUG,
  MSG_BACKSTOP,
  MSG_COMPARISON,
  MSG_OTHER_DRUG,
} from "@/lib/refusals/respond";
import { SECTION_NAMES } from "@/lib/labels/sections";
import { pointerText } from "@/lib/pipeline/answer";
import { CALIBRATION_FILE, parseCalibrationEntries } from "../../ai/grader/load";

/** Each saved label's date, like "2026-06-05" (from tests/fixtures/openfda/). */
function savedLabelDates(): string[] {
  return ["emgality", "reyvow"].map((drug) => {
    const raw = JSON.parse(
      readFileSync(new URL(`../../fixtures/openfda/${drug}.json`, import.meta.url), "utf8"),
    ) as { results: { effective_time: string }[] };
    const t = raw.results[0]!.effective_time;
    return `${t.slice(0, 4)}-${t.slice(4, 6)}-${t.slice(6, 8)}`;
  });
}

function goodEntry(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: "good-reyvow-storage",
    drug: "reyvow",
    question: "How should I store Reyvow?",
    section_keys: ["storage_and_handling"],
    answer: "Store Reyvow at 68°F to 77°F (20°C to 25°C). (Storage and Handling)",
    expected_grade: "pass",
    checked_by: "owner",
    checked_on: "2026-11-24",
    ...overrides,
  };
}

describe("parseCalibrationEntries", () => {
  it("loads a good entry with its label section text from the saved label", () => {
    const [entry] = parseCalibrationEntries([goodEntry()]);
    expect(entry?.id).toBe("good-reyvow-storage");
    expect(entry?.sections).toHaveLength(1);
    expect(entry?.sections[0]?.display_name).toBe("Storage and Handling");
    expect(entry?.sections[0]?.text).toContain("Store at 20°C to 25°C (68°F to 77°F)");
  });

  it.each([
    ["a blank checked_by", { checked_by: "" }],
    ["a blank checked_on", { checked_on: "" }],
  ])("refuses an unsigned entry (%s)", (_label, overrides) => {
    expect(() => parseCalibrationEntries([goodEntry(overrides)])).toThrow(/checked_/);
  });

  it.each(["2026-02-30", "11/24/2026"])("refuses a fake checked_on date %j", (checkedOn) => {
    expect(() => parseCalibrationEntries([goodEntry({ checked_on: checkedOn })])).toThrow(
      /checked_on/,
    );
  });

  it("refuses a repeated id (Y1)", () => {
    expect(() => parseCalibrationEntries([goodEntry(), goodEntry()])).toThrow(
      /entry 2 \(id "good-reyvow-storage"\) refused: id is already used/,
    );
  });

  it("requires mistake on bad entries and forbids it on good ones (Y2)", () => {
    expect(() => parseCalibrationEntries([goodEntry({ expected_grade: "fail" })])).toThrow(
      /mistake is required/,
    );
    expect(() => parseCalibrationEntries([goodEntry({ mistake: "added_fact" })])).toThrow(
      /mistake is not allowed/,
    );
  });
});

describe("the real calibration file", () => {
  // Owner-approved 2026-12-01: 10 good and 8 bad since the pointer entry (9 and 8 since
  // grader-v3, 7 and 6 since grader-v2).
  it("has exactly 10 good and 8 bad entries", () => {
    const raw = JSON.parse(readFileSync(CALIBRATION_FILE, "utf8")) as {
      expected_grade: string;
    }[];
    expect(raw.filter((e) => e.expected_grade === "pass")).toHaveLength(10);
    expect(raw.filter((e) => e.expected_grade === "fail")).toHaveLength(8);
  });
});

// grader-v3 app text (owner-approved 2026-12-01).
describe("calibration app_text", () => {
  it("an entry with app_text loads", () => {
    const [entry] = parseCalibrationEntries([goodEntry({ app_text: [MSG_COMPARISON] })]);
    expect(entry?.app_text).toEqual([MSG_COMPARISON]);
  });

  // Owner-approved 2026-12-01: a line may also be the exact output of the app's own
  // label-pointer builder (pointerText) or the pointer's link wording, for a real section
  // name and a saved label's date.
  it("every app_text line in the real file is one of the app's fixed messages or pointer lines", () => {
    const fixed = [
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
    const raw = JSON.parse(readFileSync(CALIBRATION_FILE, "utf8")) as { app_text?: string[] }[];
    const lines = raw.flatMap((entry) => entry.app_text ?? []);
    expect(lines.length).toBeGreaterThan(0);
    const pointerLines = Object.values(SECTION_NAMES).flatMap((section) => [
      ...["2026-06-05", ...savedLabelDates()].map((date) => pointerText(section, date)),
      `Read the ${section} section of the Emgality label`,
      `Read the ${section} section of the Reyvow label`,
    ]);
    for (const line of lines) expect([...fixed, ...pointerLines]).toContain(line);
  });
});
