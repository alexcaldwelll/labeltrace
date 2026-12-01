// T038: the reading-level check for AI-written answers (FR-016; research R13).
//
// The Flesch-Kincaid grade:
//   0.39 × (words per sentence) + 11.8 × (syllables per word) − 15.59
// - Sentences end at ".", "!", or "?" (followed by a space or the end), or at a line
//   break.
// - Words are counted the same way as the word-count check (word-count.ts).
// - Syllables come from the `syllable` package, except that a number counts as 1
//   syllable (the package counts "240" as 0, which would make answers with numbers
//   look easier than they are).
// - Drug names (Emgality, Reyvow, galcanezumab, galcanezumab-gnlm, lasmiditan) and
//   every section display name (sections.ts) are removed before counting, ignoring
//   capitals (spec Assumptions: they may push the score up and are kept when needed).
// - Text with no words left scores 0.
// Passes at grade 9 or lower.
import { syllable } from "syllable";

import { SECTION_NAMES } from "@/lib/labels/sections";
import { answerWords } from "./word-count";

/** The highest grade that passes (FR-016). */
export const MAX_READING_GRADE = 9;

const DRUG_NAMES = ["galcanezumab-gnlm", "galcanezumab", "lasmiditan", "Emgality", "Reyvow"];

/** Names left out of the score, longest first so a longer name is removed whole. */
const LEFT_OUT = [...DRUG_NAMES, ...Object.values(SECTION_NAMES)].sort(
  (a, b) => b.length - a.length,
);

function escape(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const LEFT_OUT_PATTERN = new RegExp(
  `(?<![\\p{L}\\p{N}-])(?:${LEFT_OUT.map(escape).join("|")})(?![\\p{L}\\p{N}-])`,
  "giu",
);

/** The text with drug names and section names removed. */
export function withoutNames(text: string): string {
  return text.replace(LEFT_OUT_PATTERN, " ");
}

function syllablesIn(word: string): number {
  if (/^\p{N}/u.test(word)) return 1;
  return syllable(word);
}

/** The Flesch-Kincaid grade of a text, with drug and section names left out. */
export function readingGrade(text: string): number {
  const sentences = withoutNames(text)
    .split(/\n+|(?<=[.!?])\s+/)
    .filter((sentence) => answerWords(sentence).length > 0);
  const words = sentences.flatMap((sentence) => answerWords(sentence));
  if (words.length === 0) return 0;
  const syllables = words.reduce((total, word) => total + syllablesIn(word), 0);
  return 0.39 * (words.length / sentences.length) + 11.8 * (syllables / words.length) - 15.59;
}

/** Passes at grade 9 or lower. */
export function passesReadingLevel(text: string): boolean {
  return readingGrade(text) <= MAX_READING_GRADE;
}
