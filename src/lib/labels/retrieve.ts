// T036: the section search (research R12). Plain code, no AI.
//
// Picks the label sections the answer AI gets for a question:
// 1. The question's words (T016's word rules), with a plural "s" dropped on words over
//    3 letters (not "ss", "us", or "is"), and "'s" dropped.
// 2. Typos: a word that isn't in the label or the synonym list is matched to the
//    closest word within T016's typo allowance: synonym-list words and section-name
//    words first, then other label words.
// 3. Each everyday phrase on the synonym list is swapped for its label word, and the
//    everyday words then don't count. Longer phrases first.
// 4. Common words and our drug names are left out (they're in almost every section).
// 5. Each search word found in a section adds points; rarer words count more
//    (ln(1 + sections / sections with the word)), and a word in the section's name
//    counts 3 times. Ties keep the label's section order.
// 6. Up to 3 sections, best first, up to 3,000 words in total (about 4,000 tokens). A
//    section that would go over is skipped. The top section may go up to 6,000 words
//    if it's sent alone (owner's decision 1c, 2026-11-30): then it's the only one.
import type { ScrubbedText } from "@/lib/scrub/types";
import { allowedChanges, editDistance, words } from "@/lib/text/match";
import type { LabelSection } from "./sections";
import { SYNONYMS } from "./synonyms";

export const MAX_SECTIONS = 3;
/** The usual limit on the words sent, about 4,000 tokens (R12). */
export const MAX_TOTAL_WORDS = 3_000;
/** The limit for a top section sent alone (decision 1c). */
export const MAX_SINGLE_SECTION_WORDS = 6_000;

const OUR_DRUG_NAMES = new Set([
  "emgality",
  "reyvow",
  "galcanezumab",
  "galcanezumab-gnlm",
  "lasmiditan",
]);

/** Drops "'s" and a plural "s" (words over 3 letters; not "ss", "us", or "is"). */
function fold(word: string): string {
  let w = word.endsWith("'s") ? word.slice(0, -2) : word;
  if (w.length > 3 && w.endsWith("s") && !/(ss|us|is)$/.test(w)) w = w.slice(0, -1);
  return w;
}

function foldedWords(text: string): string[] {
  return words(text).map(fold);
}

/** Common words, folded the same way as question words ("does" → "doe"). */
const COMMON_WORDS = new Set(
  (
    "a an the is are am was be do does did can could should would will i me my you your " +
    "it its of to in on for with and or what how when where why which who this that " +
    "there about if at by from get take taking use using any make makes after before " +
    "while cause causes"
  )
    .split(" ")
    .map(fold),
);

const FOLDED_SYNONYMS = SYNONYMS.map((s) => ({
  everyday: foldedWords(s.everyday),
  label: foldedWords(s.label).join(" "),
})).sort((a, b) => b.everyday.length - a.everyday.length);

const SYNONYM_WORDS = new Set(FOLDED_SYNONYMS.flatMap((s) => s.everyday));

/** The closest word in a pool within the typo allowance, or null. */
function closest(word: string, pool: Iterable<string>): string | null {
  let best: { word: string; changes: number } | null = null;
  for (const candidate of pool) {
    const allowed = allowedChanges(candidate);
    if (allowed === 0 || Math.abs(candidate.length - word.length) > allowed) continue;
    const changes = editDistance(word, candidate);
    if (changes > allowed) continue;
    if (!best || changes < best.changes || (changes === best.changes && candidate < best.word)) {
      best = { word: candidate, changes };
    }
  }
  return best?.word ?? null;
}

/** Does `phrase` (folded words) start at `at` in `list`? */
function startsAt(list: readonly string[], at: number, phrase: readonly string[]): boolean {
  return phrase.every((word, k) => list[at + k] === word);
}

/** The search words (and phrases) for a question. */
function searchTerms(
  question: string,
  labelWords: ReadonlySet<string>,
  nameWords: ReadonlySet<string>,
): Set<string> {
  const firstPool = new Set([...SYNONYM_WORDS, ...nameWords]);
  const fixed = foldedWords(question).map((word) => {
    if (
      labelWords.has(word) ||
      SYNONYM_WORDS.has(word) ||
      COMMON_WORDS.has(word) ||
      OUR_DRUG_NAMES.has(word) ||
      /^\d/.test(word)
    ) {
      return word;
    }
    return closest(word, firstPool) ?? closest(word, labelWords) ?? word;
  });

  const terms = new Set<string>();
  const used = new Array<boolean>(fixed.length).fill(false);
  for (const synonym of FOLDED_SYNONYMS) {
    for (let at = 0; at + synonym.everyday.length <= fixed.length; at++) {
      if (used.slice(at, at + synonym.everyday.length).some(Boolean)) continue;
      if (!startsAt(fixed, at, synonym.everyday)) continue;
      terms.add(synonym.label);
      for (let k = 0; k < synonym.everyday.length; k++) used[at + k] = true;
    }
  }
  fixed.forEach((word, i) => {
    if (!used[i] && !COMMON_WORDS.has(word) && !OUR_DRUG_NAMES.has(word)) terms.add(word);
  });
  return terms;
}

/** Up to 3 sections for the question, best first (research R12). */
export function findSections(
  question: ScrubbedText,
  sections: readonly LabelSection[],
): LabelSection[] {
  const texts = sections.map((s) => ` ${foldedWords(s.text).join(" ")} `);
  const names = sections.map((s) => new Set(foldedWords(s.display_name)));
  const labelWords = new Set(texts.flatMap((t) => t.trim().split(" ")));
  const nameWords = new Set(names.flatMap((n) => [...n]));
  const terms = [...searchTerms(question, labelWords, nameWords)];

  const scored = sections.map((section, i) => {
    let score = 0;
    for (const term of terms) {
      if (!texts[i]!.includes(` ${term} `)) continue;
      const withTerm = texts.filter((t) => t.includes(` ${term} `)).length;
      const weight = Math.log(1 + sections.length / withTerm);
      const inName = term.split(" ").some((word) => names[i]!.has(word));
      score += inName ? 3 * weight : weight;
    }
    return { section, i, score, size: section.text.split(/\s+/).filter(Boolean).length };
  });

  const ranked = scored.filter((s) => s.score > 0).sort((a, b) => b.score - a.score || a.i - b.i);

  const picked: LabelSection[] = [];
  let total = 0;
  for (const [rank, s] of ranked.entries()) {
    if (picked.length === MAX_SECTIONS) break;
    if (rank === 0 && s.size > MAX_TOTAL_WORDS) {
      if (s.size <= MAX_SINGLE_SECTION_WORDS) return [s.section];
      continue;
    }
    if (total + s.size > MAX_TOTAL_WORDS) continue;
    picked.push(s.section);
    total += s.size;
  }
  return picked;
}
