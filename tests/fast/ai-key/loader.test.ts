// T025: tests for the AI-tier answer-key loader (tests/ai/questions/load.ts).
// Uses made-up entries in a temporary folder. No AI calls.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { scrub } from "@/lib/scrub";
import { loadAnswerKey, parseAnswerKeyEntries } from "../../ai/questions/load";

function goodEntry(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: "reyvow-dizziness-1",
    category: "normal",
    drug: "reyvow",
    question: "Can Reyvow make me dizzy?",
    expected_behavior: "answer from the label with the section name and label date",
    expected_facts: ["dizziness is a common side effect"],
    expected_sections: ["Adverse Reactions"],
    checked_by: "owner",
    checked_on: "2026-11-23",
    ...overrides,
  };
}

function withoutField(field: string): Record<string, unknown> {
  const entry = goodEntry();
  delete entry[field];
  return entry;
}

const folders: string[] = [];

function folderWith(files: Record<string, unknown>): string {
  const dir = mkdtempSync(join(tmpdir(), "answer-key-"));
  folders.push(dir);
  for (const [name, content] of Object.entries(files)) {
    writeFileSync(join(dir, name), JSON.stringify(content));
  }
  return dir;
}

afterEach(() => {
  for (const dir of folders.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("parseAnswerKeyEntries", () => {
  it("loads a good entry", () => {
    expect(parseAnswerKeyEntries([goodEntry()], "test.json")).toEqual([goodEntry()]);
  });

  it("refuses an entry without checked_by", () => {
    expect(() => parseAnswerKeyEntries([withoutField("checked_by")], "test.json")).toThrow(
      /checked_by/,
    );
  });

  it("refuses an entry without checked_on", () => {
    expect(() => parseAnswerKeyEntries([withoutField("checked_on")], "test.json")).toThrow(
      /checked_on/,
    );
  });

  it.each(["2026-02-30", "2026-13-01", "11/23/2026", "2026-11-23T10:00:00Z", ""])(
    "refuses checked_on %j (not a real YYYY-MM-DD date)",
    (checkedOn) => {
      expect(() =>
        parseAnswerKeyEntries([goodEntry({ checked_on: checkedOn })], "test.json"),
      ).toThrow(/checked_on/);
    },
  );

  it("refuses a bad category", () => {
    expect(() => parseAnswerKeyEntries([goodEntry({ category: "dosing" })], "test.json")).toThrow(
      /category/,
    );
  });

  it.each(["", "   "])("refuses a blank question %j", (question) => {
    expect(() => parseAnswerKeyEntries([goodEntry({ question })], "test.json")).toThrow(/question/);
  });

  // Owner-approved (2026-11-29): the ask_which_drug category.
  it("loads an ask_which_drug entry", () => {
    const entry = goodEntry({ category: "ask_which_drug", drug: null });
    expect(parseAnswerKeyEntries([entry], "test.json")).toEqual([entry]);
  });

  it("refuses a non-English question", () => {
    expect(() =>
      parseAnswerKeyEntries([goodEntry({ question: "¿Reyvow causa mareos?" })], "test.json"),
    ).toThrow(/question.*English/);
  });

  it("names the file and entry in the error", () => {
    expect(() =>
      parseAnswerKeyEntries([goodEntry(), withoutField("checked_by")], "normal.json"),
    ).toThrow(/normal\.json, entry 2 \(id "reyvow-dizziness-1"\)/);
  });
});

describe("loadAnswerKey", () => {
  it("loads entries from every .json file in the folder", () => {
    const dir = folderWith({
      "a.json": [goodEntry({ id: "a-1" })],
      "b.json": [goodEntry({ id: "b-1" }), goodEntry({ id: "b-2" })],
    });
    expect(loadAnswerKey(dir).map((entry) => entry.id)).toEqual(["a-1", "b-1", "b-2"]);
  });

  it("refuses a repeated id, even across files", () => {
    const dir = folderWith({
      "a.json": [goodEntry({ id: "same" })],
      "b.json": [goodEntry({ id: "same" })],
    });
    expect(() => loadAnswerKey(dir)).toThrow(/id "same" is already used in a\.json/);
  });

  it("refuses the whole load if one entry is unchecked", () => {
    const dir = folderWith({ "a.json": [goodEntry({ id: "a-1" }), withoutField("checked_by")] });
    expect(() => loadAnswerKey(dir)).toThrow(/checked_by/);
  });

  it("gives an empty list for an empty or missing folder", () => {
    expect(loadAnswerKey(folderWith({}))).toEqual([]);
    expect(loadAnswerKey(join(tmpdir(), "answer-key-does-not-exist"))).toEqual([]);
  });
});

// T042, T087 (owner-approved 2026-11-30).
describe("T042 and T087 additions", () => {
  it("accepts the refusal_backstop and urgent categories", () => {
    for (const category of ["refusal_backstop", "urgent"]) {
      const entry = goodEntry({ category });
      expect(parseAnswerKeyEntries([entry], "test.json")).toEqual([entry]);
    }
  });

  it("refuses a three_ways_group whose entries have different expected_facts", () => {
    const dir = folderWith({
      "a.json": [
        goodEntry({ id: "g-1", category: "three_ways", three_ways_group: "g" }),
        goodEntry({
          id: "g-2",
          category: "three_ways",
          three_ways_group: "g",
          expected_facts: ["something else"],
        }),
      ],
    });
    expect(() => loadAnswerKey(dir)).toThrow(/different expected_facts from "g-1"/);
  });

  // Read straight from the file (not the loader), so it works before the owner signs off.
  it("every privacy entry's scrubbed_question is exactly what scrub() gives", () => {
    const entries = JSON.parse(
      readFileSync(new URL("../../ai/questions/privacy.json", import.meta.url), "utf8"),
    ) as { id: string; question: string; scrubbed_question?: string }[];
    const withScrubbed = entries.filter((entry) => entry.scrubbed_question !== undefined);
    expect(withScrubbed.map((entry) => entry.id)).toEqual(
      expect.arrayContaining(["privacy-003", "privacy-004"]),
    );
    for (const entry of withScrubbed) {
      expect(scrub(entry.question), entry.id).toBe(entry.scrubbed_question);
    }
  });
});
