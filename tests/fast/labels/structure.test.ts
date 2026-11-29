// T095: section text with line breaks at lists, table cells, headings, and paragraphs
// (src/lib/labels/structure.ts, src/lib/labels/sections.ts; owner's release blocker,
// 2026-11-29). Uses the saved openFDA labels in tests/fixtures/openfda/.
import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { splitSentences } from "@/lib/emergency/excerpts";
import { labelSections } from "@/lib/labels/sections";
import { decodeEntities } from "@/lib/labels/structure";

type Drug = "emgality" | "reyvow";

function record(drug: Drug): Record<string, unknown> {
  const reply = JSON.parse(
    readFileSync(new URL(`../../fixtures/openfda/${drug}.json`, import.meta.url), "utf8"),
  ) as { results: Record<string, unknown>[] };
  return reply.results[0]!;
}

/** A section's text the old way: the plain field's pieces joined by a blank line. */
function plainText(drug: Drug, fieldKey: string): string {
  return (record(drug)[fieldKey] as string[])
    .map((piece) => piece.trim())
    .filter((piece) => piece !== "")
    .join("\n\n");
}

function section(drug: Drug, fieldKey: string): string {
  const found = labelSections(record(drug)).find((s) => s.field_key === fieldKey);
  if (!found) throw new Error(`No ${fieldKey} in the saved ${drug} label`);
  return found.text;
}

describe("structured section text (T095)", () => {
  it("the list lead-in keeps its two items", () => {
    expect(section("emgality", "spl_patient_package_insert").split("\n")).toContain(
      "Allergic reactions, including itching, rash, hives, and trouble breathing, can happen after receiving EMGALITY. This can happen days after using EMGALITY. Call your healthcare provider or get emergency medical help right away if you have any of the following symptoms, which may be part of an allergic reaction: swelling of the face, mouth, tongue, or throat; trouble breathing",
    );
  });

  it("a bold heading is its own sentence", () => {
    const sentences = splitSentences(section("emgality", "spl_patient_package_insert"));
    expect(sentences).toContain("Constipation with serious complications.");
  });

  it("a table cell's text doesn't run into the next cell", () => {
    const lines = section("emgality", "how_supplied").split("\n");
    expect(lines).toContain("Prefilled pen");
    expect(lines).toContain("0002-1436-11");
  });

  it("a section with no marked-up copy is exactly as before", () => {
    for (const drug of ["emgality", "reyvow"] as const) {
      expect(record(drug).warnings_and_cautions_table).toBeUndefined();
      expect(section(drug, "warnings_and_cautions")).toBe(plainText(drug, "warnings_and_cautions"));
    }
  });
});

// The owner's addition (2026-11-29): HTML entities become real characters.
describe("decodeEntities", () => {
  it("decodes named and numbered entities", () => {
    expect(decodeEntities("A &amp; B &lt; C &gt; D &quot;E&quot; &apos;F&apos;")).toBe(
      "A & B < C > D \"E\" 'F'",
    );
    expect(decodeEntities("25&#176;C, 77&#xB0;F, &#x2265;2%")).toBe("25°C, 77°F, ≥2%");
  });
});

// Owner-approved (2026-11-29, detail 1): no word is ever added, dropped, or changed.
describe("no words lost", () => {
  /** Every character but spaces and line breaks, after decoding; ";" is dropped on both
   * sides because the structure adds "; " between list items. */
  const words = (text: string) => decodeEntities(text).replace(/[\s;]+/g, "");

  for (const drug of ["emgality", "reyvow"] as const) {
    it(`every ${drug} section keeps exactly the plain text's words, in order`, () => {
      for (const s of labelSections(record(drug))) {
        expect(words(s.text), s.field_key).toBe(words(plainText(drug, s.field_key)));
      }
    });
  }
});
