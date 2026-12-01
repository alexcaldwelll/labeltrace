// T038: the answer checks: word count (FR-015) and reading level (FR-016).
// The sample texts and their grades were approved by the owner on 2026-11-30.
import { describe, expect, it } from "vitest";

import { passesReadingLevel } from "@/lib/checks/reading-level";
import { passesWordCount } from "@/lib/checks/word-count";

const words = (n: number) => Array.from({ length: n }, () => "word").join(" ");

describe("word count", () => {
  it("120 words passes", () => {
    expect(passesWordCount(words(120))).toBe(true);
  });

  it("121 words fails", () => {
    expect(passesWordCount(words(121))).toBe(false);
  });
});

describe("reading level", () => {
  it("a known grade-6 sample passes", () => {
    expect(
      passesReadingLevel(
        "Store the pen in the refrigerator until you are ready to use it, and keep it in its box to protect it from light. Before your injection, leave the pen out at room temperature for about 30 minutes. Do not warm it in a microwave or in hot water. If you need to, you may keep the pen out of the refrigerator for up to 7 days.",
      ),
    ).toBe(true);
  });

  it("a known grade-14 sample fails", () => {
    expect(
      passesReadingLevel(
        "Serious allergic reactions, such as trouble breathing and hives, have been reported after treatment, sometimes appearing several days after the injection. If a serious allergic reaction happens, treatment should be stopped and appropriate medical care should be started right away.",
      ),
    ).toBe(false);
  });

  it('a sentence repeating "galcanezumab" isn\'t pushed over by the drug name', () => {
    expect(passesReadingLevel("Keep galcanezumab cold. Never freeze galcanezumab.")).toBe(true);
  });
});
