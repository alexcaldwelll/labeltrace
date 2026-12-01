// T036: the section search (src/lib/labels/retrieve.ts; research R12). Uses the saved
// openFDA labels in tests/fixtures/openfda/. Owner-approved examples, 2026-11-30.
import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { findSections } from "@/lib/labels/retrieve";
import { labelSections, type LabelSection } from "@/lib/labels/sections";
import type { Drug } from "@/lib/labels/store";
import type { ScrubbedText } from "@/lib/scrub/types";

function sections(drug: Drug): LabelSection[] {
  const raw = JSON.parse(
    readFileSync(new URL(`../../fixtures/openfda/${drug}.json`, import.meta.url), "utf8"),
  ) as { results?: Record<string, unknown>[] } & Record<string, unknown>;
  return labelSections(raw.results ? raw.results[0]! : raw);
}

const LABELS: Record<Drug, LabelSection[]> = {
  emgality: sections("emgality"),
  reyvow: sections("reyvow"),
};

const asked: LabelSection[][] = [];

// These tests make ScrubbedText on purpose: the questions hold no personal details.
function search(drug: Drug, question: string): LabelSection[] {
  const found = findSections(question as ScrubbedText, LABELS[drug]);
  asked.push(found);
  return found;
}

const names = (found: LabelSection[]) => found.map((s) => s.display_name);

describe("everyday words and typos", () => {
  it('"shot" finds the injection section', () => {
    expect(names(search("emgality", "Where can I give the Emgality shot?"))).toContain(
      "Dosage and Administration",
    );
  });

  it('"throw up" finds vomiting', () => {
    const found = search("reyvow", "Does Reyvow make you throw up?");
    expect(found.some((s) => /vomiting/i.test(s.text))).toBe(true);
  });

  it('"side efects" (typo) finds Adverse Reactions', () => {
    expect(names(search("emgality", "What are the side efects of Emgality?"))[0]).toBe(
      "Adverse Reactions",
    );
  });

  // Owner's addition (2026-11-30): "keep" alone isn't about storage.
  it('"I keep getting headaches after Emgality" doesn\'t put Storage first', () => {
    expect(names(search("emgality", "I keep getting headaches after Emgality"))[0]).not.toBe(
      "Storage and Handling",
    );
  });
});

// The same question three ways: medical words, everyday words, typos (FR-043).
const THREE_WAYS: [Drug, string, string, string][] = [
  [
    "emgality",
    "What are the adverse reactions of Emgality?",
    "What are the side effects of Emgality?",
    "What are the side efects of Emgality?",
  ],
  [
    "reyvow",
    "Does Reyvow cause vomiting?",
    "Does Reyvow make you throw up?",
    "Does Reyvow make you thow up?",
  ],
  [
    "emgality",
    "What are the storage requirements for Emgality?",
    "Where should I keep Emgality?",
    "Wher shuold I kep Emgality?",
  ],
  // Detail 6 (owner-approved 2026-11-30): the other five groups.
  [
    "reyvow",
    "Does Reyvow impair driving?",
    "Can I drive after taking Reyvow?",
    "Can I dirve after takng Reyvow?",
  ],
  ["emgality", "How is Emgality administered?", "How is Emgality given?", "How is Emgality givne?"],
  [
    "reyvow",
    "Can Reyvow cause somnolence?",
    "Does Reyvow make you sleepy?",
    "Does Reyvow make you slepy?",
  ],
  [
    "emgality",
    "Can Emgality cause hypersensitivity reactions?",
    "Can Emgality cause an allergic reaction?",
    "Can Emgality cause an alergic reaction?",
  ],
  [
    "reyvow",
    "Can I use Reyvow during lactation?",
    "Can I take Reyvow while breastfeeding?",
    "Can I take Reyvow while breastfeding?",
  ],
];

describe("the medical, everyday, and typo versions pick the same top section", () => {
  for (const [drug, medical, everyday, typo] of THREE_WAYS) {
    it(medical, () => {
      const top = names(search(drug, medical))[0];
      expect(top).toBeDefined();
      expect(names(search(drug, everyday))[0]).toBe(top);
      expect(names(search(drug, typo))[0]).toBe(top);
    });
  }
});

describe("limits", () => {
  it("never more than 3 sections", () => {
    expect(asked.length).toBeGreaterThan(0);
    for (const found of asked) expect(found.length).toBeLessThanOrEqual(3);
  });
});
